import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * 기기 '동작 줄이기'(Reduce Motion) 설정 — 켜져 있으면 모션을 최소화한다.
 * 설정이 바뀌면 즉시 따라간다.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setReduce(!!v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => setReduce(!!v));
    return () => {
      alive = false;
      try {
        sub?.remove?.();
      } catch {
        /* 구버전 RN 대비 */
      }
    };
  }, []);
  return reduce;
}
