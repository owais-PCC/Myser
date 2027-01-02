import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:myserly/theme.dart';

void main() {
  // A see-through title bar counts as black for Flutter, which then asks for white signs on a white page.
  for (final page in Brightness.values) {
    testWidgets('The clock can be read under a title bar on a ${page.name} page', (tester) async {
      await tester.pumpWidget(MaterialApp(theme: theme(page), home: Scaffold(appBar: AppBar(title: const Text('Accounts')))));
      await tester.pump();
      expect(SystemChrome.latestStyle?.statusBarIconBrightness, page == Brightness.light ? Brightness.dark : Brightness.light);
    });
  }
}
