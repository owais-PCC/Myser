import 'dart:typed_data';

import 'package:file_selector/file_selector.dart' show XFile;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../forms.dart';
import '../receipts.dart';
import '../widgets.dart';
import 'add.dart';

/// Receipts shared from other apps that wait to be checked. They are only on this phone (ADR-047).
class WaitingPage extends ConsumerWidget {
  const WaitingPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) => SubPage(
    title: 'Receipts to check',
    child: ListView(padding: const EdgeInsets.only(bottom: 32), children: [
      Narrow(
        child: Loaded(ref.watch(waitingProvider), retry: () => ref.invalidate(waitingProvider), builder: (receipts) => receipts.isEmpty
            ? const Nothing('All checked', icon: Icons.receipt_long_outlined, text: 'In another app, share a photo or PDF of a receipt and choose Myserly. It waits here until you check it.')
            : Section(children: [for (final (i, r) in receipts.indexed) _Row(r, i + 1, key: ValueKey(r.path))])),
      ),
    ]),
  );
}

class _Row extends ConsumerStatefulWidget {
  const _Row(this.receipt, this.place, {super.key});
  final XFile receipt;
  final int place;

  @override
  ConsumerState<_Row> createState() => _RowState();
}

class _RowState extends ConsumerState<_Row> {
  late final Future<Uint8List> _bytes = widget.receipt.readAsBytes();

  @override
  Widget build(BuildContext context) => ListTile(
    contentPadding: const EdgeInsets.fromLTRB(16, 4, 8, 4),
    leading: ClipRRect(
      borderRadius: BorderRadius.circular(14),
      child: SizedBox.square(
        dimension: 52,
        child: FutureBuilder(future: _bytes, builder: (_, s) {
          const paper = CategoryIcon(null, null, fallback: Icons.receipt_long_outlined);
          final bytes = s.data;
          return bytes == null || !(typeOf(bytes)?.startsWith('image/') ?? false) ? paper : Image.memory(bytes, fit: BoxFit.cover, cacheWidth: 200, excludeFromSemantics: true, errorBuilder: (_, _, _) => paper);
        }),
      ),
    ),
    title: Text('Receipt ${widget.place}'), subtitle: const Text('Tap to check and save'),
    trailing: IconButton(
      icon: const Icon(Icons.delete_outline_rounded), tooltip: 'Remove receipt ${widget.place}',
      onPressed: () => confirm(context, title: 'Remove this receipt?', text: 'It hasn’t been recorded. The picture in the other app stays.', action: 'Remove', run: () => forgetShared(ref, widget.receipt)),
    ),
    onTap: () => checkReceipt(context, widget.receipt),
  );
}
