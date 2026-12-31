// Pieces used on several screens.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import 'api/myser_api.dart' hide Problem;
import 'connection.dart';
import 'data.dart';
import 'dates.dart';
import 'money.dart';
import 'theme.dart';

class LoadError extends StatelessWidget {
  const LoadError(this.error, {super.key, required this.retry});
  final Object error;
  final VoidCallback retry;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.all(24),
    child: Column(mainAxisSize: MainAxisSize.min, spacing: 12, children: [
      Text(Problem.of(error).message, textAlign: TextAlign.center),
      OutlinedButton(onPressed: retry, child: const Text('Try again')),
    ]),
  );
}

/// Shows what is loaded, also while it loads again. Until then a spinner, or what went wrong.
class Loaded<T> extends StatelessWidget {
  const Loaded(this.value, {super.key, required this.retry, required this.builder});
  final AsyncValue<T> value;
  final VoidCallback retry;
  final Widget Function(T value) builder;

  @override
  Widget build(BuildContext context) => switch (value) {
    AsyncValue(hasValue: true, :final value) => builder(value as T),
    AsyncValue(:final error?) => LoadError(error, retry: retry),
    _ => const Padding(padding: EdgeInsets.all(32), child: Center(child: CircularProgressIndicator())),
  };
}

/// Keeps text and rows readable on a tablet.
class Narrow extends StatelessWidget {
  const Narrow({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Align(alignment: Alignment.topCenter, heightFactor: 1, child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 600), child: child));
}

class Failure extends StatelessWidget {
  const Failure(this.error, {super.key});
  final Object? error;

  @override
  Widget build(BuildContext context) => error == null
      ? const SizedBox.shrink()
      : Semantics(liveRegion: true, child: Text(Problem.of(error).message, style: TextStyle(color: Theme.of(context).colorScheme.error)));
}

/// A button that shows it is working and can't be pressed twice.
class BusyButton extends StatelessWidget {
  const BusyButton({super.key, required this.busy, required this.onPressed, required this.child});
  final bool busy;
  final VoidCallback? onPressed;
  final Widget child;

  @override
  Widget build(BuildContext context) => FilledButton(
    onPressed: busy ? null : onPressed,
    child: busy ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2.5)) : child,
  );
}

class CategoryIcon extends StatelessWidget {
  const CategoryIcon(this.icon, this.color, {super.key, this.fallback});
  final String? icon;
  final String? color;
  final IconData? fallback;

  @override
  Widget build(BuildContext context) {
    final value = color == null ? null : int.tryParse(color!.replaceFirst('#', ''), radix: 16);
    return ExcludeSemantics(
      child: Container(
        width: 40, height: 40, alignment: Alignment.center,
        decoration: BoxDecoration(
          color: value == null ? Theme.of(context).colorScheme.surfaceContainerHighest : Color(0xff000000 | value).withValues(alpha: 0.18),
          borderRadius: BorderRadius.circular(10),
        ),
        // Always this size: the name next to it grows with the phone's text size.
        child: icon == null && fallback != null ? Icon(fallback, size: 20) : Text(icon ?? '•', style: const TextStyle(fontSize: 18), textScaler: TextScaler.noScaling),
      ),
    );
  }
}

const _payments = {'invoice': 'Invoice payment', 'bill': 'Bill payment', 'credit_note': 'Refund paid', 'vendor_credit': 'Refund received'};

/// How a transaction is described: what it was for and which accounts it touched.
({String what, String where, String? icon, String? color}) describe(Transaction t, Map<String, Account> accounts) {
  String name(String? id) => accounts[id]?.name ?? '';
  final category = accounts[t.splits.firstOrNull?.categoryId.value];
  final (what, icon) = switch (t.kind) {
    TransactionKind.transfer => ('Transfer', '⇄'),
    TransactionKind.payment => (_payments[t.documents.firstOrNull?.type.toJson()] ?? 'Payment', '🧾'),
    _ => ('${category?.name ?? ''}${t.splits.length > 1 ? ' +${t.splits.length - 1}' : ''}', category?.icon),
  };
  final from = name(t.accountId.value);
  return (what: what, where: t.toAccountId == null ? from : '$from → ${name(t.toAccountId)}', icon: icon, color: category?.color);
}

String signed(Transaction t) => '${switch (t.direction) { TransactionDirection.in2 => '+', TransactionDirection.out => '−', _ => '' }}${money(t.totalMinor.value, t.currency.value)}';

/// One transaction in a list. Tapping it shows everything about it.
class TransactionRow extends ConsumerWidget {
  const TransactionRow(this.transaction, {super.key, this.showDate = false});
  final Transaction transaction;
  final bool showDate;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final t = transaction;
    final d = describe(t, ref.watch(accountByIdProvider));
    final title = t.payee ?? t.description ?? d.what;
    return ListTile(
      leading: CategoryIcon(d.icon, d.color),
      title: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text([if (showDate) showDay(t.date), if (title != d.what) d.what, d.where].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis),
      trailing: Text(signed(t), style: Theme.of(context).textTheme.titleMedium?.copyWith(color: t.direction == TransactionDirection.in2 ? MoneyColors.of(context).moneyIn : null)),
      onTap: () => showModalBottomSheet<void>(context: context, isScrollControlled: true, showDragHandle: true, useSafeArea: true, builder: (_) => _Details(t)),
    );
  }
}

class _Details extends ConsumerStatefulWidget {
  const _Details(this.transaction);
  final Transaction transaction;

  @override
  ConsumerState<_Details> createState() => _DetailsState();
}

class _DetailsState extends ConsumerState<_Details> {
  bool _busy = false;
  Object? _error;

  Future<void> _delete() async {
    final t = widget.transaction;
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete this?'),
        content: const Text('Balances and reports will no longer count it.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
          TextButton(onPressed: () => Navigator.pop(context, true), child: const Text('Delete')),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    setState(() {
        _busy = true;
        _error = null;
      });
    try {
      await ref.read(apiProvider).transactions.voidTransaction(entityId: ref.read(entityProvider).id, transactionId: t.id);
      if (!mounted) return;
      refreshBooks(ref.invalidate);
      final messenger = ScaffoldMessenger.of(context);
      Navigator.pop(context);
      messenger.showSnackBar(const SnackBar(content: Text('Deleted')));
    } catch (error) {
      if (mounted) setState(() {
        _busy = false;
        _error = error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.transaction;
    final accounts = ref.watch(accountByIdProvider);
    final d = describe(t, accounts);
    final text = Theme.of(context).textTheme;
    Widget row(String label, String value) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        SizedBox(width: 96, child: Text(label, style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant))),
        Expanded(child: Text(value)),
      ]),
    );
    return Narrow(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, mainAxisSize: MainAxisSize.min, children: [
          Text(signed(t), style: text.headlineMedium),
          Text(t.payee ?? t.description ?? d.what, style: text.titleMedium),
          const SizedBox(height: 12),
          row('Date', showDay(t.date)),
          row(t.toAccountId == null ? 'Account' : 'Accounts', d.where),
          if (t.splits.length > 1)
            for (final s in t.splits) row(accounts[s.categoryId.value]?.name ?? '', money(s.amountMinor.value, t.currency.value))
          else
            row('Category', d.what),
          if (t.documents.isNotEmpty) row('For', t.documents.map((x) => x.number ?? 'No number').join(', ')),
          if (t.notes != null) row('Notes', t.notes!),
          if (t.receipts.isNotEmpty) row('Receipts', '${t.receipts.length} attached. Open them on the website.'),
          const SizedBox(height: 12),
          Failure(_error),
          if (ref.watch(entityProvider).canPost)
            OutlinedButton(onPressed: _busy ? null : _delete, style: OutlinedButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error), child: const Text('Delete')),
        ]),
      ),
    );
  }
}
