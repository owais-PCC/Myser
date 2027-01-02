// Getting a receipt into the app, reading what is on it, and looking at it again.
import 'dart:async';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' show MultipartFile;
import 'package:http_parser/http_parser.dart' show MediaType;
import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:printing/printing.dart';

import 'api/myser_api.dart' hide Problem;
import 'connection.dart';
import 'data.dart';
import 'dates.dart';
import 'forms.dart';
import 'motion.dart';
import 'pdf.dart';
import 'scan.dart';
import 'widgets.dart';

/// Google's reader of receipts exists for phones only, not for browsers.
const canReadPhotos = !kIsWeb;

enum ReceiptFrom { camera, photos, files }

/// The parts of the phone that receipts come through. Replaced in tests.
final phoneProvider = Provider((ref) => const Phone());

class Phone {
  const Phone();
  static const _channel = MethodChannel('myserly/phone');

  Future<XFile?> pick(ReceiptFrom from) => switch (from) {
    // Large enough to read, small enough to send quickly. This also turns an iPhone's own format into JPEG.
    ReceiptFrom.camera => ImagePicker().pickImage(source: ImageSource.camera, maxWidth: 2400, maxHeight: 3200, imageQuality: 85),
    ReceiptFrom.photos => ImagePicker().pickImage(source: ImageSource.gallery, maxWidth: 2400, maxHeight: 3200, imageQuality: 85),
    ReceiptFrom.files => openFile(acceptedTypeGroups: const [
      XTypeGroup(label: 'Receipts', mimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'], extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp'], uniformTypeIdentifiers: ['com.adobe.pdf', 'public.image']),
    ]),
  };

  /// A statement downloaded from a bank. Phones disagree about what kind of file these are, so every file can be chosen and the server says what it can’t read.
  Future<XFile?> statement() => openFile();

  /// The words of a PDF, as the server takes them.
  Future<String> pdfWords(Uint8List pdf, String? password) => wordsOfPdf(pdf, password);

  /// What was shared to the app from other ones and waits to be checked, oldest first.
  Future<List<XFile>> shared() async {
    try {
      return [for (final path in await _channel.invokeListMethod<String>('shared') ?? <String>[]) XFile(path)];
    } on MissingPluginException {
      return [];
    }
  }

  /// Deletes one of those from the phone.
  Future<void> forget(XFile receipt) => _channel.invokeMethod('forget', receipt.path);

  /// The text on a photo, read on the phone. Empty when this phone can't.
  Future<List<Word>> read(String path) async {
    try {
      final found = await _channel.invokeListMethod<Map<Object?, Object?>>('read', path) ?? [];
      double at(Map<Object?, Object?> w, String side) => (w[side]! as num).toDouble();
      return [for (final w in found) (text: w['text']! as String, left: at(w, 'left'), top: at(w, 'top'), bottom: at(w, 'bottom'))];
    } on MissingPluginException {
      return [];
    } on PlatformException {
      return [];
    }
  }
}

/// The receipts shared from other apps that wait on this phone (ADR-047).
final waitingProvider = FutureProvider<List<XFile>>((ref) => ref.watch(phoneProvider).shared());

Future<void> forgetShared(WidgetRef ref, XFile receipt) async {
  await ref.read(phoneProvider).forget(receipt);
  ref.invalidate(waitingProvider);
}

/// By its first bytes: a file's name can be anything.
String? typeOf(Uint8List bytes) {
  bool starts(List<int> with_, [int at = 0]) => bytes.length > at + with_.length && [for (var i = 0; i < with_.length; i++) bytes[at + i] == with_[i]].every((same) => same);
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47])) return 'image/png';
  if (starts([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  if (starts([0x66, 0x74, 0x79, 0x70], 4)) return 'image/heic';
  return null;
}

/// Sends a receipt to the server. The same key for every attempt.
Future<Receipt> uploadReceipt(WidgetRef ref, XFile file, Uint8List bytes, String key) {
  final type = typeOf(bytes);
  if (type == null) throw const Problem('That isn’t a photo or PDF.');
  if (bytes.length > 10 * 1024 * 1024) throw const Problem('That file is larger than 10 MB.');
  final ending = switch (type) { 'application/pdf' => 'pdf', 'image/png' => 'png', 'image/webp' => 'webp', 'image/heic' => 'heic', _ => 'jpg' };
  final name = file.name.toLowerCase().endsWith('.$ending') ? file.name : 'receipt.$ending';
  return ref.read(apiProvider).receipts.uploadReceipt(entityId: ref.read(entityProvider).id, idempotencyKey: key, file: MultipartFile.fromBytes('file', bytes, filename: name, contentType: MediaType.parse(type)));
}

/// Reads a photo of a receipt. Null for a PDF, or when nothing useful was found.
Future<Scan?> scanReceipt(WidgetRef ref, XFile file, Uint8List bytes) async {
  if (!canReadPhotos || !(typeOf(bytes)?.startsWith('image/') ?? false)) return null;
  final entity = ref.read(entityProvider);
  final words = await ref.read(phoneProvider).read(file.path);
  return words.isEmpty ? null : scan(rows(words), currency: entity.currency, country: entity.country, today: today());
}

Future<XFile?> askForReceipt(BuildContext context, Phone phone) async {
  Widget icon(IconData i) => Icon(i, color: Theme.of(context).colorScheme.onPrimaryContainer);
  final from = await choose(context, 'Add a receipt', [
    option(ReceiptFrom.camera, 'Take a photo', detail: canReadPhotos ? 'Myserly reads the amount, date and shop' : null, leading: icon(Icons.photo_camera_outlined)),
    option(ReceiptFrom.photos, 'Choose a photo', leading: icon(Icons.photo_library_outlined)),
    option(ReceiptFrom.files, 'Choose a file', detail: 'A PDF or an image', leading: icon(Icons.attach_file_rounded)),
  ]);
  if (from == null) return null;
  try {
    return await phone.pick(from.value);
  } on PlatformException {
    throw const Problem('The phone didn’t allow that. Check the permissions of Myserly in the phone’s settings.');
  }
}

final _contentProvider = FutureProvider.autoDispose.family<Uint8List, String>((ref, id) async =>
    Uint8List.fromList(await ref.watch(apiProvider).receipts.downloadReceipt(entityId: ref.watch(entityProvider).id, receiptId: Id(id))));

/// A receipt as large as the screen, to zoom into.
class ReceiptPage extends ConsumerWidget {
  const ReceiptPage(this.receipt, {super.key});
  final Receipt receipt;

  @override
  Widget build(BuildContext context, WidgetRef ref) => SubPage(
    title: receipt.fileName,
    child: Loaded(ref.watch(_contentProvider(receipt.id.value)), retry: () => ref.invalidate(_contentProvider(receipt.id.value)), builder: (bytes) => receipt.mimeType == 'application/pdf'
        // The preview would load its reader from another company's address.
        ? kIsWeb ? PdfPages(bytes) : PdfPreview(build: (_) => bytes, canChangePageFormat: false, canChangeOrientation: false, canDebug: false, allowPrinting: false, pdfFileName: receipt.fileName)
        : InteractiveViewer(maxScale: 6, child: Center(child: Image.memory(bytes, semanticLabel: receipt.fileName, errorBuilder: (_, _, _) => const Nothing('This phone can’t show this kind of picture', text: 'Open it on the website instead.'))))),
  );
}

/// The receipt while it is being read: light runs down the paper.
class Scanning extends StatefulWidget {
  const Scanning(this.bytes, {super.key});
  final Uint8List bytes;

  @override
  State<Scanning> createState() => _ScanningState();
}

class _ScanningState extends State<Scanning> with SingleTickerProviderStateMixin {
  late final _run = AnimationController(vsync: this, duration: const Duration(milliseconds: 1100));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    still(context) ? _run.stop() : unawaited(_run.repeat(reverse: true));
  }

  @override
  void dispose() {
    _run.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      label: 'Reading the receipt', liveRegion: true,
      child: Container(
        height: 120, clipBehavior: Clip.antiAlias, decoration: BoxDecoration(borderRadius: BorderRadius.circular(20), color: scheme.primaryContainer),
        child: Stack(fit: StackFit.expand, children: [
          if (typeOf(widget.bytes)?.startsWith('image/') ?? false) Opacity(opacity: 0.55, child: Image.memory(widget.bytes, fit: BoxFit.cover, cacheWidth: 800, excludeFromSemantics: true, errorBuilder: (_, _, _) => const SizedBox.shrink())),
          AnimatedBuilder(
            animation: _run,
            builder: (_, child) => Align(alignment: Alignment(0, _run.value * 2.6 - 1.3), child: child),
            child: Container(height: 46, decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [for (final a in [0.0, 0.85, 0.0]) Mood.forest.glow.withValues(alpha: a)]))),
          ),
          Center(child: Container(padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 7), decoration: BoxDecoration(color: scheme.surface, borderRadius: BorderRadius.circular(20)), child: ExcludeSemantics(child: Text('Reading the receipt…', style: Theme.of(context).textTheme.titleSmall)))),
        ]),
      ),
    );
  }
}
