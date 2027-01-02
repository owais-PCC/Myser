// See browser.dart.
import 'dart:js_interop';
import 'dart:ui';

import 'package:web/web.dart';

@JS('navigator.standalone')
external bool? get _onHomeScreen;

bool get installed => (_onHomeScreen ?? false) || window.matchMedia('(display-mode: standalone)').matches;

void leaveFor(String url) {
  // Where to return if it can't be finished (see the API's app-sign-in.ts).
  document.cookie = 'myserly.from=app; path=/auth; max-age=86400; samesite=lax';
  window.location.assign(url);
}

void showInstall() {
  window.localStorage.removeItem('myserly.app.here');
  window.location.reload();
}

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
