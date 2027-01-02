// See browser.dart.
import 'dart:js_interop';
import 'dart:ui';

import 'package:web/web.dart';

@JS('navigator.standalone')
external bool? get _onHomeScreen;

bool get installed => (_onHomeScreen ?? false) || window.matchMedia('(display-mode: standalone)').matches;

void leaveFor(String url) => window.location.assign(url);

String? takeSignInError() {
  final error = URL(window.location.href).searchParams.get('error');
  if (error != null) window.history.replaceState(window.history.state, '', window.location.pathname);
  return error;
}

void paintBar(Color color) {
  final old = document.querySelector('meta[name="theme-color"]');
  final meta = old ?? (document.createElement('meta')..setAttribute('name', 'theme-color'));
  if (old == null) document.head!.append(meta);
  meta.setAttribute('content', '#${(color.toARGB32() & 0xffffff).toRadixString(16).padLeft(6, '0')}');
}
