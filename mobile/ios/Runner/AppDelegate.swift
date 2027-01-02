import Flutter
import UIKit
import Vision

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(name: "myserly/phone", binaryMessenger: engineBridge.applicationRegistrar.messenger())
    channel.setMethodCallHandler { call, result in
      switch call.method {
      // Sharing to the app needs an extension of its own on iPhone, which isn't made yet.
      case "shared": result([String]())
      case "forget": result(nil)
      case "read": self.read(call.arguments as? String ?? "", result)
      default: result(FlutterMethodNotImplemented)
      }
    }
  }

  /// Reads the text on a photo with the phone's own Vision framework (lib/receipts.dart).
  private func read(_ path: String, _ result: @escaping FlutterResult) {
    DispatchQueue.global(qos: .userInitiated).async {
      let request = VNRecognizeTextRequest()
      request.recognitionLevel = .accurate
      request.usesLanguageCorrection = false
      let handler = VNImageRequestHandler(url: URL(fileURLWithPath: path))
      var words: [[String: Any]] = []
      if (try? handler.perform([request])) != nil {
        words = (request.results ?? []).compactMap { found in
          guard let text = found.topCandidates(1).first?.string else { return nil }
          // Vision counts from the bottom. Dart expects the top.
          let box = found.boundingBox
          return ["text": text, "left": box.minX, "top": 1 - box.maxY, "bottom": 1 - box.minY]
        }
      }
      DispatchQueue.main.async { result(words) }
    }
  }
}
