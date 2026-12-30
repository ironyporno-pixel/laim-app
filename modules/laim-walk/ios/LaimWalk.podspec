require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'LaimWalk'
  s.version        = package['version']
  s.summary        = package['description']
  s.description    = package['description']
  s.license        = package['license']
  s.author         = package['author']
  s.homepage       = package['homepage']
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.4'
  s.source         = { git: 'https://github.com/ironyporno-pixel/laim-app.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES'
  }

  s.ios.deployment_target = '16.4'

  # ARKit(월드 트래킹·raycast) + SceneKit(측정 점 표시) + AVFoundation(카메라 단독 폴백) + CoreImage(프레임 JPEG 저장)
  # + Vision(문서 스캔 글자 인식 OCR · 빌드 23) + QuickLook(앱 안 AR Quick Look · 빌드 25)
  # + CoreMotion(0.5× 초광각·줌 방향 가이드 — deviceMotion 자이로·중력 · 빌드 27)
  # + QuickLookThumbnailing(저장된 3D 목록 썸네일 — QLThumbnailGenerator · 빌드 30)
  s.frameworks = 'ARKit', 'SceneKit', 'AVFoundation', 'CoreImage', 'Vision', 'QuickLook', 'QuickLookThumbnailing', 'CoreMotion'

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
