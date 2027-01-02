import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../documents.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../receipts.dart';
import '../widgets.dart';
import 'add.dart';
import 'document.dart';

/// Everything about one transaction, and what can be done with it.
class Details extends ConsumerWidget {
  const Details(this.transaction, {super.key});
  final Transaction transaction;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = transaction;
    final accounts = ref.watch(accountByIdProvider);
    final entity = ref.watch(entityProvider);
    final d = describe(t, accounts);
    final text = Theme.of(context).textTheme;
    final scheme = Theme.of(context).colorScheme;
    // Someone else's. Once they have left, whoever keeps the books can take it out.
    final members = ref.watch(membersProvider).value;
    final mine = !t.hidden || (members != null && !members.any((m) => m.userId == t.createdBy));
    final payment = t.kind == TransactionKind.payment;
    final known = payment || [TransactionKind.expense, TransactionKind.income, TransactionKind.transfer].contains(t.kind);
    final currency = t.currency.value;
    Widget row(String label, Widget value) => Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
      SizedBox(width: 96, child: Text(label, style: TextStyle(color: scheme.onSurfaceVariant))),
      Expanded(child: value),
    ]);
    Widget amount(String label, int minor) => Row(spacing: 12, children: [Expanded(child: Text(label)), Text(money(minor, currency), style: const TextStyle(fontFeatures: [FontFeature.tabularFigures()]))]);

    return Sheet(children: [
      Row(spacing: 14, children: [
        CategoryIcon(d.icon, d.color),
        Expanded(child: Text(t.hidden ? 'Private expense' : t.payee ?? t.description ?? d.what, style: text.titleLarge)),
      ]),
      FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Rolling(signed(t), style: text.displaySmall)),
      row('Date', Text(showDay(t.date))),
      row(t.toAccountId == null ? 'Account' : 'Accounts', Text(d.where)),
      if (t.toAccountId != null && t.receivedMinor != null && accounts[t.toAccountId]?.currency.value != currency) row('Arrived', Text(money(t.receivedMinor!, accounts[t.toAccountId]?.currency.value ?? currency))),
      if (t.splits.length > 1)
        row('Categories', Column(spacing: 6, children: [for (final s in t.splits) amount(accounts[s.categoryId.value]?.name ?? '', s.amountMinor.value)]))
      else if (t.toAccountId == null && !t.private)
        row(payment ? 'Kind' : 'Category', Text(d.what)),
      if (t.documents.isNotEmpty)
        row('For', Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (final x in t.documents)
            InkWell(
              onTap: () => openPage<void>(context, DocumentPage(x.documentId.value)),
              child: Padding(padding: const EdgeInsets.only(bottom: 8), child: DefaultTextStyle.merge(style: TextStyle(color: scheme.onPrimaryContainer, fontWeight: FontWeight.w500), child: amount(x.number ?? words(x.type).one, x.amountMinor.value))),
            ),
        ])),
      if (ref.watch(addedByProvider(t.createdBy)) case final by?) row('Added by', Text(by)),
      if (t.private) Text(t.hidden ? 'What it was for is only shown to the person who added it.' : 'Private. The others see the amount, but not what it was for.', style: TextStyle(color: scheme.onSurfaceVariant)),
      if (t.notes != null) row('Notes', Text(t.notes!)),
      if (t.recurringId != null) row('Repeats', const Text('Added by a recurring entry. Changes here are for this date only.')),
      if (t.items.isNotEmpty)
        Theme(
          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
          child: ExpansionTile(
            tilePadding: EdgeInsets.zero, title: Text('${t.items.length} items on the receipt'), childrenPadding: const EdgeInsets.only(bottom: 8),
            children: [for (final item in t.items) Padding(padding: const EdgeInsets.symmetric(vertical: 4), child: amount(item.quantity.value == '1' ? item.name : '${item.quantity.value} × ${item.name}', item.totalMinor.value))],
          ),
        ),
      if (t.receipts.isNotEmpty)
        Wrap(spacing: 8, children: [
          for (final r in t.receipts)
            ActionChip(avatar: const Icon(Icons.receipt_long_outlined, size: 18), label: Text(r.fileName, overflow: TextOverflow.ellipsis), onPressed: () => openPage<void>(context, ReceiptPage(r))),
        ]),
      if (entity.canPost && known && mine) ...[
        if (payment) Text('To correct a payment, delete it and record it again.', style: TextStyle(color: scheme.onSurfaceVariant)),
        Row(spacing: 10, children: [
          Expanded(
            child: OutlinedButton(
              style: OutlinedButton.styleFrom(foregroundColor: scheme.error),
              onPressed: () async {
                final messenger = ScaffoldMessenger.of(context);
                final gone = await confirm(
                  context, title: payment ? 'Delete this payment?' : 'Delete this?', action: 'Delete',
                  text: payment ? 'What it settled is open again.' : 'Balances and reports will no longer count it.',
                  run: () => ref.read(apiProvider).transactions.voidTransaction(entityId: entity.id, transactionId: t.id),
                );
                if (!gone || !context.mounted) return;
                Navigator.pop(context);
                say(messenger, 'Deleted');
              },
              child: const Text('Delete'),
            ),
          ),
          if (!payment && !t.hidden)
            Expanded(
              child: FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size(64, 50)),
                onPressed: () {
                  final navigator = Navigator.of(context)..pop();
                  navigator.push(MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => AddScreen(transaction: t)));
                },
                child: const Text('Edit'),
              ),
            ),
        ]),
      ],
    ]);
  }
}
