import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../forms.dart';
import '../motion.dart';
import 'add.dart';
import 'bank.dart';
import 'contacts.dart';
import 'document_edit.dart';
import 'documents.dart';

/// Everything a business can add, in the words of someone who doesn't keep books for a living. Same as web/src/components/NewMenu.tsx.
class NewMenu extends ConsumerWidget {
  const NewMenu({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    void open(Widget page, {bool full = false}) {
      unawaited(HapticFeedback.selectionClick());
      final navigator = Navigator.of(context)..pop();
      unawaited(navigator.push(MaterialPageRoute<void>(fullscreenDialog: full, builder: (_) => page)));
    }

    Widget item(IconData icon, String label, String about, VoidCallback onTap) => Springy(
      depth: 0.97, onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(spacing: 14, children: [
          Container(width: 48, height: 48, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(17)), child: Icon(icon, size: 22, color: scheme.onPrimaryContainer)),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: text.titleMedium), Text(about, style: text.bodyMedium?.copyWith(color: scheme.onSurfaceVariant)),
          ])),
        ]),
      ),
    );
    Widget group(String title, List<Widget> items) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Semantics(header: true, child: Text(title, style: text.bodyMedium?.copyWith(color: scheme.onSurfaceVariant, fontWeight: FontWeight.w600))),
      const SizedBox(height: 4),
      ...items,
    ]);

    return Sheet(title: 'Add something new', children: [
      group('Money out', [
        item(Icons.north_east_rounded, 'Expense', 'Something you already paid', () => open(const AddScreen(), full: true)),
        item(Icons.receipt_outlined, 'Bill', 'An invoice you owe a vendor', () => open(const DocumentEdit(type: DocumentType.bill))),
        item(Icons.credit_card_rounded, 'Pay a bill', 'Choose from what is unpaid', () => open(const UnpaidPage(DocumentType.bill))),
        item(Icons.undo_rounded, 'Vendor credit', 'Also called a debit note', () => open(const DocumentEdit(type: DocumentType.vendorCredit))),
      ]),
      group('Money in', [
        item(Icons.request_quote_outlined, 'Estimate', 'Also called a quote', () => open(const DocumentEdit(type: DocumentType.estimate))),
        item(Icons.description_outlined, 'Invoice', 'Ask a customer to pay you', () => open(const DocumentEdit(type: DocumentType.invoice))),
        item(Icons.payments_outlined, 'Receive payment', 'A customer paid an invoice', () => open(const UnpaidPage(DocumentType.invoice))),
        item(Icons.south_west_rounded, 'Income', 'Paid on the spot, no invoice', () => open(const AddScreen(kind: EntryKind.income), full: true)),
        item(Icons.undo_rounded, 'Credit note', 'Take something off an invoice', () => open(const DocumentEdit(type: DocumentType.creditNote))),
      ]),
      group('Other', [
        item(Icons.person_add_alt_rounded, 'Contact', 'A customer or vendor', () {
          final navigator = Navigator.of(context)..pop();
          unawaited(openSheet<void>(navigator.context, (_) => const ContactForm()));
        }),
        item(Icons.swap_horiz_rounded, 'Transfer', 'Between your own accounts', () => open(const AddScreen(kind: EntryKind.transfer), full: true)),
        item(Icons.account_balance_outlined, 'Bank statement', 'Let your bank do the typing', () => open(const BankPage(importing: true))),
        item(Icons.event_repeat_rounded, 'Recurring', 'Rent, salary, subscriptions', () => open(const AddScreen(repeating: true), full: true)),
      ]),
    ]);
  }
}
