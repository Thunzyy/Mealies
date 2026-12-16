Pod::Spec.new do |s|
  s.name = 'MealieLauncherIcon'
  s.version = '1.0.0'
  s.summary = "Alternate launcher icons for Mealie's"
  s.homepage = 'https://github.com/Thunzyy/Mealies'
  s.license = { :type => 'MIT' }
  s.author = "Mealie's"
  s.source = { :git => 'https://github.com/Thunzyy/Mealies.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
