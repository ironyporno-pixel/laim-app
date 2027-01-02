/** 라임(LAIM) v1 도메인 타입 */

export type Process =
  | '목공'
  | '전기'
  | '타일'
  | '도배'
  | '설비'
  | '철거'
  | '필름'
  | '페인트'
  | '마루'
  | '장판'
  | '가구'
  | '창호'
  | '금속'
  | '방수'
  | '미장'
  | '에어컨'
  | '양중'
  | '청소'
  | '폐기물'
  | '보양'
  | '유리'
  | '설계'
  | '디자인'
  | '기타';
export type ProcessFilter = '전체' | Process;

/** 현장 인력 역할 5종 */
export type WorkerRole = '반장/팀' | '기공' | '준기공' | '조공' | '인부';
/** 회원 유형 — 작업자면 현장 역할(WorkerRole)이, 아니면 유형 자체가 역할이 된다 */
export type AccountType = '작업자' | '인테리어 업체' | '건축업체' | '건축가·설계자' | '디자이너' | '발주자' | '기타';
export type MemberRole = Exclude<AccountType, '작업자'>;
/** 앱이 아는 모든 역할 — 작업자 5종 + 회원 유형 6종 (domain/roles.ts의 목록) */
export type AnyRole = WorkerRole | MemberRole;
export type RoleFilter = '전체' | WorkerRole;

/** 계약 · 지급 방식 3종: 일당 / 도급 / 팀 */
export type PayType = '일당' | '도급' | '팀' | '협의';

export type LevelKey = 'rookie' | 'standard' | 'pro' | 'master' | 'grandmaster';

export interface LevelSpec {
  key: LevelKey;
  lv: number;
  ko: string;
  en: string;
  /** 이 등급이 되기 위한 최소 신뢰도 */
  minTemp: number;
  /** 완료 작업 수 */
  minJobs: number;
  /** 재호출(다시 부르고 싶어요) 횟수 */
  minRehires: number;
  /** 받은 추천 태그 수 */
  minTags: number;
}

/** 등급 판정에 필요한 최소 지표 */
export interface LevelMetrics {
  temp: number;
  completedJobs: number;
  rehires: number;
  tagsCount: number;
  noShows?: number;
}

export interface Profile extends LevelMetrics {
  name: string;
  initial: string;
  dong: string;
  processes: Process[];
  /** 내 대표 역할 — 작업자면 반장/팀 · 기공 등 5종, 아니면 회원 유형(건축가·설계자 등) */
  role: AnyRole;
  /** 회원 유형 — 작업자 / 인테리어 업체 / 건축가·설계자 / 디자이너 */
  accountType?: string;
  careerYears: number;
  bio: string;
  equipment: string;
  tagsReceived: string[];
  verifiedBiz: boolean;
  /** 휴대폰 본인 인증 완료 여부 */
  verifiedPhone: boolean;
  responseRate: number;
  /** 프로필 사진 (없으면 첫 글자 아바타) */
  photoUri?: string | null;
  /** 실서버가 알려 주는 관리자 권한 — 체험 모드(시드)에는 없고 항상 false 로 본다 */
  isAdmin?: boolean;
  /** 표시용 닉네임 — 서버가 내려주면 이름 대신 홈 인사에 쓴다(없으면 name) (2027-01-02) */
  nickname?: string | null;
  /** 업체(공급사) 담당자로 연결된 앱 계정 — 마이 > 관리자 콘솔 자리가 업체 콘솔 입장으로 바뀐다 (GET /api/me · 0047) */
  isVendor?: boolean;
}

export type JobStatus = '모집중' | '마감' | '완료';

export interface Job {
  id: string;
  /** 올린 사람 계정 id (서버 DTO · 공개 프로필 /user/:id 로 들어갈 때 쓴다) */
  ownerId?: string;
  urgent: boolean;
  process: Process;
  /** 모집 역할 (반장/팀 · 기공 · 준기공 · 조공 · 인부) — 여러 개면 쉼표로 이어 저장 */
  role: string;
  title: string;
  /** 지원자 목록 요약 바에 쓰는 짧은 제목 */
  shortTitle: string;
  /** 현장명 예: 잠실 리센츠 34평 */
  site: string;
  dong: string;
  lat: number;
  lng: number;
  /** 시작일: 오늘로부터 며칠 뒤 (0 = 오늘) */
  startInDays: number;
  /** 기간 (일) */
  periodDays: number;
  /** 작업 시간 예: 08:30~17:30 */
  timeRange: string;
  payType: PayType;
  /** 원 단위 */
  payAmount: number;
  contractor: string;
  contractorTemp: number;
  contractorBiz: boolean;
  contractorResponseRate: number;
  /** 시작 전 지원자 수 (내가 지원하지 않은 남의 공고 표시용) */
  applicants: number;
  /** 등록 경과 분 (추천순 정렬용) */
  minsAgo: number;
  /** assets/jobs 파일 키 (현장 사진을 안 올린 공고는 없음) */
  imageKey?: JobImageKey | null;
  /** 사용자가 올린 현장 사진 (최대 10장, 데이터 URL) */
  photos?: string[];
  /** photos 와 같은 순서의 목록용 썸네일 주소 — 서버가 아직 안 내려주면 없음(AppImage 가 원본으로 폴백) */
  photoThumbs?: string[];
  memo: string;
  mine?: boolean;
  status: JobStatus;
  /** 방금 등록한 내 공고 — 홈 피드 최상단 고정 */
  justCreated?: boolean;
  /** 확정된 지원자 이름 (마감된 내 공고) */
  confirmedWith?: string;
  createdAt: number;
}

export type JobImageKey =
  | 'sub-mok-kitchen'
  | 'sub-mok-ceiling'
  | 'sub-mok-door'
  | 'sub-mok-floor'
  | 'sub-elec-light'
  | 'sub-elec-panel'
  | 'sub-tile-bath'
  | 'sub-tile-kitchen'
  | 'sub-paper-silk'
  | 'sub-paper-hapji'
  | 'sub-plumb-faucet'
  | 'sub-plumb-leak'
  | 'sub-demo-full'
  | 'sub-demo-waste'
  | 'sub-film-door'
  | 'sub-film-kitchen';

/** 내가 남의 공고에 지원한 상태 */
export type MyApplicationStatus = '지원완료' | '채팅중' | '작업확정' | '작업완료' | '다음에';

export interface MyApplication {
  id: string;
  jobId: string;
  roomId: string;
  status: MyApplicationStatus;
  message: string;
  available: string;
  /** 내가 직접 제시한 급여 (없으면 공고 급여대로) */
  proposedPay?: number;
  createdAt: number;
}

/** 내가 올린 공고에 들어온 지원자 */
export type ApplicantStatus = '지원완료' | '채팅중' | '작업확정' | '작업완료' | '다음에';

export interface Applicant extends LevelMetrics {
  id: string;
  jobId: string;
  name: string;
  initial: string;
  /** 주력 공정 텍스트 예: '목공', '도배' */
  processLabel: string;
  /** 지원자 역할 (반장/팀 · 기공 · 준기공 · 조공 · 인부) */
  role: WorkerRole;
  careerYears: number;
  yearsLabel: string;
  distanceKm: number;
  /** 받은 추천 태그 (최신·대표 순) */
  tags: string[];
  message: string;
  available: string;
  /** 지원자가 직접 제시한 급여 (없으면 공고 급여대로) */
  proposedPay?: number;
  status: ApplicantStatus;
  roomId?: string;
}

/** 내가 올린 구직글 — 구직자가 자기 소개와 희망 조건을 올려 구인하는 분들이 볼 수 있게 한다 */
export interface SeekerPost {
  id: string;
  /** 올린 사람 계정 id (서버 DTO · 공개 프로필 /user/:id 로 들어갈 때 쓴다) */
  userId?: string;
  /** 올린 사람(구직자) 이름 · 이니셜 · 지역 · 경력 */
  name: string;
  initial: string;
  /** 구직자 프로필 사진 — 있으면 구직 카드의 왼쪽 정사각 유리 타일이 사진으로 바뀐다 (없으면 이니셜) */
  photoUri?: string | null;
  dong: string;
  careerYears: number;
  process: Process;
  role: WorkerRole;
  title: string;
  body: string;
  payType: PayType;
  payAmount: number;
  available: string;
  /** 작성자 신뢰도(°) — 추천순 정렬·카드 표시용 (없으면 표시 생략) */
  temp?: number;
  /** 작성자가 받은 추천 태그 수 — 추천순 정렬·카드 표시용 */
  tagsCount?: number;
  createdAt: number;
  /** 내가 올린 구직글인지 */
  mine?: boolean;
}

export type ChatMessageKind = 'text' | 'system' | 'confirm' | 'review';

export interface ConfirmCard {
  dateLabel: string;
  timeLabel: string;
  address: string;
  payLabel: string;
  payNote: string;
}

export interface ReviewCard {
  tags: string[];
  delta: number;
  /** 'to-them' = 내가 상대에게 남긴 후기, 'to-me' = 상대가 나에게 남긴 후기 */
  direction: 'to-them' | 'to-me';
  note?: string;
}

export interface ChatMessage {
  id: string;
  from: 'me' | 'them' | 'system';
  kind: ChatMessageKind;
  text: string;
  /** 표시용 시간 예: '오전 10:24' */
  time: string;
  createdAt: number;
  confirm?: ConfirmCard;
  review?: ReviewCard;
  /** 사진 메시지의 사진들 — 1600px 내외 JPEG data URL (최대 3장) */
  images?: string[];
  /** 영상 메시지 — 서버 영상은 url 이 /api/chat-media/<id> 에서 시작한다 */
  video?: ChatVideo;
  /** 앱에서만 쓰는 전송 상태 (tmp- 메시지 전용 · 서버 DTO 에는 없다) */
  pending?: ChatMessagePending;
  /** 영상 업로드 진행률 0~1 (pending === 'uploading' 일 때) */
  uploadRatio?: number;
  /** 전송 실패 안내 문구 */
  pendingError?: string;
  /** 실패한 사진·영상 메시지를 다시 보낼 때 쓰는 로컬 영상 파일 */
  localVideo?: PendingChatVideo;
}

/** 아직 서버로 보내지 않은(업로드 전) 영상 파일 정보 */
export interface PendingChatVideo {
  /** 기기 안의 파일 주소 (file://… · 웹은 blob:) */
  uri: string;
  mime: string;
  durationMs: number;
  width: number;
  height: number;
  fileSize?: number;
}

/** 영상 메시지 참조 — 서버 DTO 와 같다 */
export interface ChatVideo {
  id: string;
  /** /api/chat-media/<id> 또는 (보내는 중) 기기 안의 로컬 주소 */
  url: string;
  durationMs?: number;
  width?: number;
  height?: number;
  size?: number;
  mime?: string;
}

export type ChatMessagePending = 'uploading' | 'sending' | 'failed';

/** 채팅방 상태 — 서버 DTO 는 취소된 방을 status '취소' 로 내려준다 (rooms.cancelled_at 기준) */
export type RoomStatus = '지원완료' | '채팅중' | '작업확정' | '작업완료' | '취소';

/** 작업 확정 취소 · 상대 노쇼 신고 종류 (서버 POST /api/rooms/:id/cancel 의 kind) */
export type RoomCancelKind = 'cancel' | 'noshow';

export interface ChatRoom {
  id: string;
  jobId: string;
  /** 공고 지원으로 열린 방('job', 기본) · 구직글 제안으로 열린 방('proposal') · 자재 편집샵 업체 문의 방('shop' · id `shoproom_…`) */
  kind?: 'job' | 'proposal' | 'shop';
  /** 자재 편집샵 업체 문의 방 메타 (서버 DTO · kind==='shop') */
  shopChat?: {
    vendorId?: string;
    sku?: string;
    productName?: string;
    orderNo?: string;
    notice?: string;
  };
  /** 구직 제안 방이면 연결된 구직글 id */
  seekerPostId?: string | null;
  /** 상대 계정 id (서버 DTO · 채팅방 헤더에서 상대 공개 프로필 /user/:id 로 들어갈 때 쓴다) */
  peerId?: string;
  /** 상대 이름 */
  peerName: string;
  peerInitial: string;
  /** 상대 프로필 사진 */
  peerPhoto?: string | null;
  peerTemp: number;
  /** 상대가 지원자일 때만 등급 배지를 보여 준다 */
  peerLevel?: LevelKey;
  peerRole: 'contractor' | 'applicant';
  jobTitle: string;
  payLabel: string;
  status: RoomStatus;
  /** 작업이 취소·노쇼 신고로 닫혔는지 (서버 DTO cancelled) */
  cancelled?: boolean;
  /** 취소 종류 — 'cancel' 작업 취소 · 'noshow' 상대 노쇼 신고 */
  cancelKind?: RoomCancelKind | null;
  /** 취소·노쇼 사유 */
  cancelReason?: string | null;
  unread: number;
  messages: ChatMessage[];
  updatedAt: number;
  /** 내가 지원한 공고의 채팅방이면 연결된 지원 id */
  myApplicationId?: string;
  /** 내 공고에 지원한 지원자와의 채팅방이면 지원자 id */
  applicantId?: string;
  reviewedByMe?: boolean;
  reviewedByThem?: boolean;
  /** 상대가 이 채팅방을 마지막으로 읽은 시각 (ms) — 내 메시지 '읽음' 표시에 쓴다 */
  peerLastReadAt?: number;
}

export interface Dong {
  id: string;
  /** 짧은 이름 예: 잠실동 */
  name: string;
  /** 전체 이름 예: 송파구 잠실동 */
  fullName: string;
  lat: number;
  lng: number;
}

export type DateFilter = '전체' | '오늘' | '내일' | '이번 주';


/**
 * 커뮤니티 8대 메뉴 중 글쓰기 카테고리 7개 (2026-12-30 개편 — '전체·인기'는 모아보기 피드라 제외)
 *  · review 현장톡 · pay 단가·일당 · warn 주의·미수금 · sos 현장 SOS · tip 시공 노하우 · market 장터·나눔 · promo 팀·업체 홍보
 *  · DB `cat` 값은 기존 4개(review·tip·market·promo)를 그대로 두고 새 3개(pay·warn·sos)만 추가했다.
 */
export type CommunityKind = 'review' | 'pay' | 'warn' | 'sos' | 'tip' | 'market' | 'promo';

/** 중고장터 분류 */
export type MarketCategory = '남은 자재' | '중고 공구' | '기타';

/** 커뮤니티 게시글 — 작업후기 · 기술공유 · 중고장터 · 셀프홍보 */
export interface CommunityPost {
  id: string;
  kind: CommunityKind;
  /** 공정 (작업후기·기술공유·셀프홍보 카드의 공정 태그 / 필터, 중고장터는 없을 수 있음) */
  process?: Process;
  /** 중고장터 분류 (kind === 'market' 일 때) */
  marketCategory?: MarketCategory;
  author: string;
  /** 작성자 계정 id (서버 live 글에만 있을 수 있음) */
  authorId?: string;
  initial: string;
  title: string;
  body: string;
  likes: number;
  comments: number;
  /** 내가 좋아요를 눌렀는지 */
  liked?: boolean;
  /** 내가 찜(북마크)했는지 — 좋아요와 별개, 서버 저장 */
  favorited?: boolean;
  createdAt: number;
  /** 셀프홍보(또는 업체 글)의 업체명 */
  sponsor?: string;
  /** 익명 글 (현장톡 · 단가·일당 · 주의·미수금) — 서버가 다른 사람에게 작성자 정보를 가린다 */
  anon?: boolean;
  /** 중고장터 가격 (원) */
  price?: number;
  /** 올린 사진 (최대 10장, 데이터 URL) */
  photos?: string[];
  /** photos 와 같은 순서의 목록용 썸네일 주소 — 서버가 아직 안 내려주면 없음(AppImage 가 원본으로 폴백) */
  photoThumbs?: string[];
  /** 장터·나눔 글 거래완료 표시 (서버 closed_at) */
  closed?: boolean;
  /** 내가 직접 올린 글 */
  mine?: boolean;
}

/** 커뮤니티 댓글 — 글 상세 화면의 댓글 목록에 쓰인다 */
export interface CommunityComment {
  id: string;
  postId: string;
  authorId?: string;
  author: string;
  initial: string;
  body: string;
  createdAt: number;
  /** 내가 쓴 댓글 */
  mine?: boolean;
}

/** 신고 대상 종류 — 서버 reports.target_type 값과 같다 */
export type ReportTargetType = 'user' | 'job' | 'chat' | 'community' | 'seeker' | 'comment' | 'etc';

/** 키워드 알림 기준 — 이 기준에 맞는 글이 새로 올라오면 알림이 온다 */
export type AlertScope = 'jobs' | 'community';

export interface AlertRule {
  id: string;
  scope: AlertScope;
  /** 빈 문자열이면 키워드 조건 없음 */
  keyword: string;
  /** '전체'면 공정 조건 없음 */
  process: ProcessFilter;
  /** 구인글: 내 동네 기준 반경 km (0이면 반경 조건 없음) */
  radiusKm: number;
  /** 구인글: 시작일이 N일 안 (0이면 날짜 조건 없음) */
  withinDays: number;
  enabled: boolean;
  createdAt: number;
}

/** 종합 알림 (종 아이콘) */
export type NoticeKind = 'chat' | 'job' | 'apply' | 'hired' | 'community' | 'system';

export interface AppNotice {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  /** 누르면 열 앱 화면 경로 (예: /room/room_xxx · /job/job_xxx · /post/cp_xxx). 없으면 알림함에 머문다 */
  link?: string | null;
  createdAt: number;
  read: boolean;
}
