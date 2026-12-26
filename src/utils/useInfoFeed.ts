import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

import { apiGetInfo, type InfoItem } from '@/api/client';

export interface InfoFeed {
  items: InfoItem[];
  /** 첫 로딩 중 (아직 결과가 없을 때만 안내를 보여 줄 수 있게) */
  loading: boolean;
  /** 마지막 요청이 실패했는지 */
  failed: boolean;
  /** 다시 받아 오기 — 당겨서 새로고침·재시도 버튼에서 부른다 */
  reload: () => Promise<void>;
}

/**
 * 현장 정보(/api/info) 피드.
 * · 화면에 들어올 때(focus)마다 조용히 다시 받아 온다
 * · 실패해도 이미 받아 둔 목록은 그대로 둔다 — 홈은 받은 정보가 없으면 섹션을 조용히 숨기고,
 *   /info 화면은 실패 안내와 '다시 불러오기'를 띄운다
 */
export function useInfoFeed(limit?: number): InfoFeed {
  const [items, setItems] = useState<InfoItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const epochRef = useRef(0);

  const reload = useCallback(async () => {
    const epoch = ++epochRef.current;
    try {
      const res = await apiGetInfo(limit);
      if (epoch !== epochRef.current) return;
      const list = Array.isArray(res.items) ? res.items : [];
      setItems(list);
      setFailed(false);
    } catch {
      if (epoch !== epochRef.current) return;
      setFailed(true);
    } finally {
      if (epoch === epochRef.current) setLoading(false);
    }
  }, [limit]);

  useFocusEffect(
    useCallback(() => {
      reload();
      return () => {
        // 화면을 벗어나면 그 전에 떠 있던 요청 결과는 버린다
        epochRef.current += 1;
      };
    }, [reload]),
  );

  return { items, loading, failed, reload };
}
