// 실행: node --test tests/contrast.test.mjs
// scripts/check-contrast.mjs 가 스킨 3종(black-lime · white-lime · laser)에서 빌드 29 변경 화면의 색 대비를
// 실제 값으로 계산해 통과하는지, 그리고 '라임 배경 + limeInk' 같은 위험 조합을 실제로 잡아내는지 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const SCRIPT = path.join(ROOT, 'scripts/check-contrast.mjs');

test('색 대비 검사 — 빌드 29 변경 화면이 스킨 3종 모두에서 기준을 넘는다', () => {
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /스킨: black-lime, white-lime, laser/);
  assert.match(r.stdout, /✅ 색 대비 검사 통과/);
  // 스킨 각각의 최소 대비가 수치로 찍힌다
  // 2027-01-02 미니멀 라이트 오로라 팔레트 — white-lime 강조는 중성 잉크(#2E3841) 위 흰 글씨(#FFFFFF) 대비 11.94
  assert.match(r.stdout, /onLime\s+lime\s+17\.21\s+11\.94\s+17\.21/);
});

test('색 대비 검사 — 일부러 넣은 "라임 배경 위 limeInk" 조합을 실패로 잡아낸다', () => {
  const bad = `import React from 'react';\nimport { StyleSheet, Text, View } from 'react-native';\nimport { colors } from '@/theme/tokens';\n` +
    `export function Bad() { return (<View style={[styles.chip, true && styles.chipOn]}><Text style={[styles.chipText, true && styles.chipTextOn]}>x</Text></View>); }\n` +
    `const styles = StyleSheet.create({\n  chip: { backgroundColor: 'rgba(255,255,255,0.08)' },\n  chipOn: { backgroundColor: colors.lime },\n  chipText: { color: 'rgba(255,255,255,0.8)' },\n  chipTextOn: { color: colors.limeInk },\n});\n`;
  const tmp = path.join(ROOT, '.tmp-contrast-bad.tsx');
  fs.writeFileSync(tmp, bad);
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '.tmp-contrast-bad.tsx'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout);
    assert.match(r.stdout, /bg=lime color=limeInk/);
    assert.match(r.stdout, /black-lime 1\.00/);
  } finally {
    fs.unlinkSync(tmp);
  }
});
