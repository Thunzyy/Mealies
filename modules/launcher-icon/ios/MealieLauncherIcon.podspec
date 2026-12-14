Pod::Spec.new do |s|
  s.name = 'MealieLauncherIcon'
  s.version = '1.0.0'
  s.summary = 'Alternate launcher icons for Mealie Mobile'
  s.homepage = 'https://github.com/Thunzyy/mealie-mobile'
  s.license = { :type => 'MIT' }
  s.author = 'Mealie Mobile'
  s.source = { :git => 'https://github.com/Thunzyy/mealie-mobile.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
