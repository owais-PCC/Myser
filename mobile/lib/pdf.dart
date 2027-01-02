// Reads the words of a PDF on the phone. Only they are sent, so the file and its password stay here (ADR-038). Same as web/src/lib/pdf.ts.
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfrx/pdfrx.dart';

import 'connection.dart';

class PasswordNeeded implements Exception {
  const PasswordNeeded();
}

/// All pages of a PDF, to scroll and zoom.
class PdfPages extends StatelessWidget {
  const PdfPages(this.bytes, {super.key});
  final Uint8List bytes;

  @override
  Widget build(BuildContext context) => FutureBuilder(
    future: pdfrxFlutterInitialize(),
    builder: (_, ready) => ready.connectionState == ConnectionState.done ? PdfViewer.data(bytes, sourceName: 'receipt ${identityHashCode(bytes)}', params: PdfViewerParams(backgroundColor: Theme.of(context).colorScheme.surfaceContainerHighest)) : const Center(child: CircularProgressIndicator()),
  );
}

bool isPdf(Uint8List bytes) => bytes.length > 5 && ascii.decode(bytes.sublist(0, 5), allowInvalid: true) == '%PDF-';

/// The JSON that the server takes instead of a PDF.
Future<String> wordsOfPdf(Uint8List bytes, String? password) async {
  await pdfrxFlutterInitialize();
  PdfDocument? file;
  try {
    file = await PdfDocument.openData(bytes, passwordProvider: createSimplePasswordProvider(password), sourceName: 'statement ${identityHashCode(bytes)} $password');
    return await wordsInFile(file);
  } on PdfPasswordException {
    throw const PasswordNeeded();
  } on PdfException {
    throw const Problem('This PDF can’t be opened. Download it from your bank again.');
  } finally {
    await file?.dispose();
  }
}

Future<String> wordsInFile(PdfDocument file) async => jsonEncode({
  'pages': [
    for (final page in file.pages.take(61))
      if (await page.loadText() case final found?) wordsIn(found.fullText, found.charRects, page.height),
  ],
});

/// Joins letters to words, each as x, baseline from the top, width, text.
List<List<Object>> wordsIn(String text, List<PdfRect> letters, double height) {
  final words = <List<Object>>[];
  double round(double n) => (n * 10).round() / 10;
  // Marks such as a comma hang below the line or float above it, so letters and digits say where it is.
  final solid = RegExp(r'[\p{L}\p{N}]', unicode: true);
  (double top, double bottom, double line)? before;
  var start = 0;
  void end(int at) {
    final parts = [for (var i = start; i < at; i++) if (i < letters.length && letters[i].right > letters[i].left) letters[i]];
    final word = text.substring(start, at);
    start = at;
    if (parts.isEmpty || word.trim().isEmpty) return;
    final (left, right) = (parts.map((r) => r.left).reduce((a, b) => a < b ? a : b), parts.map((r) => r.right).reduce((a, b) => a > b ? a : b));
    final (top, bottom) = (parts.map((r) => r.top).reduce((a, b) => a > b ? a : b), parts.map((r) => r.bottom).reduce((a, b) => a < b ? a : b));
    final feet = [for (var i = at - word.length; i < at; i++) if (i < letters.length && solid.hasMatch(text[i])) letters[i].bottom]..sort();
    final line = feet.isNotEmpty ? feet[feet.length ~/ 2] : before != null && top < before!.$1 + 3 && bottom > before!.$2 - 3 ? before!.$3 : bottom;
    before = (top, bottom, line);
    words.add([round(left), round(height - line), round(right - left), word.trim()]);
  }
  for (var i = 0; i < text.length; i++) {
    final space = text[i].trim().isEmpty;
    if (space) {
      end(i);
      start = i + 1;
    } else if (i > start && i < letters.length) {
      // Cells that stand next to each other have no space between them in some files.
      final (last, now) = (letters[i - 1], letters[i]);
      if (now.left - last.right > (last.top - last.bottom).abs().clamp(4, 20) || now.top < last.bottom || now.bottom > last.top) end(i);
    }
  }
  end(text.length);
  return words;
}
