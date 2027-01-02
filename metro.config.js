// Expo 기본 Metro 설정 그대로 — 단, 메모리가 좁은 CI/컨테이너에서 워커 스레드 생성이 OOM(SIGTRAP)으로 죽을 때만
// LAIM_METRO_SINGLE_WORKER=1 을 주면 단일 워커로 번들한다 (2027-01-02 EAS OTA export).
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
if (process.env.LAIM_METRO_SINGLE_WORKER === '1') {
  config.maxWorkers = 1;
}

module.exports = config;
