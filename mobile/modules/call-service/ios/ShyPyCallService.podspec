Pod::Spec.new do |s|
  s.name           = 'ShyPyCallService'
  s.version        = '1.0.0'
  s.summary        = 'Tells ShyPy when the person is on an ordinary phone call.'
  s.description    = 'Tells ShyPy when the person is on an ordinary phone call, so a ShyPy call can show "on hold".'
  s.license        = 'UNLICENSED'
  s.author         = 'ShyPy'
  s.homepage       = 'https://shypy.in'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CallKit'

  s.source_files = "**/*.{h,m,swift}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
