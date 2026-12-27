import CallKit
import ExpoModulesCore

// iOS side of the call service. iOS needs no foreground service: the `audio` and `voip`
// background modes in app.json keep a call alive. What this module adds is the "on a phone
// call" signal, so a ShyPy call can show "on hold".
//
// The system's call observer reports every call on the phone and needs no permission. If ShyPy
// ever registers its own calls with CallKit (the system call screen), they will show up here
// too and must be told apart from ordinary phone calls.
//
// NOT YET COMPILED OR RUN: written without a Mac. Build it and test it before relying on it.
public final class CallServiceModule: Module {
  private var observer: CXCallObserver?
  private var delegate: PhoneCallDelegate?
  private var onPhone = false

  public func definition() -> ModuleDefinition {
    Name("ShyPyCallService")

    Events("onPhoneCall")

    // Same signature as Android. The texts are for Android's notification and are not used here.
    Function("start") { (_: String, _: String, _: String) -> Bool in
      DispatchQueue.main.async { self.watch() }
      return true
    }

    Function("stop") {
      DispatchQueue.main.async { self.unwatch() }
    }

    OnDestroy {
      self.unwatch()
    }
  }

  private func watch() {
    guard observer == nil else { return }
    let delegate = PhoneCallDelegate { [weak self] calls in self?.report(calls) }
    let observer = CXCallObserver()
    observer.setDelegate(delegate, queue: DispatchQueue.main)
    self.delegate = delegate
    self.observer = observer
    onPhone = false
    report(observer.calls)
  }

  private func unwatch() {
    observer?.setDelegate(nil, queue: nil)
    observer = nil
    delegate = nil
    onPhone = false
  }

  // A call counts once it is answered: a ringing phone does not put the ShyPy call on hold.
  private func report(_ calls: [CXCall]) {
    let now = calls.contains { $0.hasConnected && !$0.hasEnded }
    if now == onPhone { return }
    onPhone = now
    sendEvent("onPhoneCall", ["active": now])
  }
}

private final class PhoneCallDelegate: NSObject, CXCallObserverDelegate {
  private let onChange: ([CXCall]) -> Void

  init(onChange: @escaping ([CXCall]) -> Void) {
    self.onChange = onChange
  }

  func callObserver(_ callObserver: CXCallObserver, callChanged call: CXCall) {
    onChange(callObserver.calls)
  }
}
