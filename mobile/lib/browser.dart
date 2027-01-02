/// What the app needs to know and do when it runs in a browser, as the app that people add to their home screen (ADR-051).
library;

import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'browser_none.dart' if (dart.library.js_interop) 'browser_web.dart' as browser;

/// Goes to another page in the same window, such as Google's.
void leaveFor(String url) => browser.leaveFor(url);

/// Why Google or the server sent the person back without signing them in. Only the first time it's asked.
String? takeSignInError() => browser.takeSignInError();

/// Whether someone uses a phone's browser and could have the app on the home screen instead.
bool get canInstall => kIsWeb && !browser.installed && (defaultTargetPlatform == TargetPlatform.iOS || defaultTargetPlatform == TargetPlatform.android);

/// Shows again how to put the app on the home screen.
void showInstall() => browser.showInstall();

/// An iPhone writes the time over the top of an installed app, always in white.
bool get _whiteClock => browser.installed && defaultTargetPlatform == TargetPlatform.iOS;

/// Keeps the phone's own bar at the top readable and in the colour of the page below it, as the Android app does by itself.
class BrowserBar extends StatefulWidget {
  const BrowserBar({required this.child, super.key});
  final Widget child;

  @override
  State<BrowserBar> createState() => _BrowserBarState();
}

class _BrowserBarState extends State<BrowserBar> with WidgetsBindingObserver {
  static const _forest = Color(0xff0b4a38);
  bool? _onLight;
  Color? _painted;

  @override
  void initState() {
    super.initState();
    SchedulerBinding.instance.addPersistentFrameCallback(_look);
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  DateTime? _asked;

  /// Only asked when no page used the Back button itself. In a browser it is easily touched and would close the app, so once isn't enough.
  @override
  Future<bool> didPopRoute() async {
    final now = DateTime.now();
    if (_asked != null && now.difference(_asked!) < const Duration(seconds: 4)) return false;
    _asked = now;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(const SnackBar(content: Text('Go back once more to leave Myserly'), duration: Duration(seconds: 4)));
    return true;
  }

  /// Pages already say whether dark or light signs suit them. Flutter passes that on just after a frame.
  void _look(Duration _) => scheduleMicrotask(() {
    if (!mounted) return;
    // ignore: invalid_use_of_visible_for_testing_member
    final onLight = SystemChrome.latestStyle?.statusBarIconBrightness == Brightness.dark;
    final color = onLight ? Theme.of(context).colorScheme.surface : _forest;
    if (color != _painted) {
      _painted = color;
      // After Flutter has set its own.
      Timer.run(() => browser.paintBar(color));
    }
    if (onLight != _onLight) setState(() => _onLight = onLight);
  });

  @override
  Widget build(BuildContext context) => Stack(textDirection: TextDirection.ltr, children: [
    Positioned.fill(child: widget.child),
    if (_whiteClock) Positioned(
      top: 0, left: 0, right: 0, height: MediaQuery.paddingOf(context).top,
      child: IgnorePointer(child: AnimatedOpacity(
        opacity: _onLight ?? false ? 1 : 0, duration: const Duration(milliseconds: 250),
        child: const ColoredBox(color: _forest),
      )),
    ),
  ]);
}
