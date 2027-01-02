// The phone app needs none of this. See browser.dart.
import 'dart:ui';

bool get installed => false;
void leaveFor(String url) => throw UnsupportedError('Only in a browser');
String? takeSignInError() => null;
void paintBar(Color color) {}
