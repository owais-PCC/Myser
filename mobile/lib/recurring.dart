// What repeats: the same rules as web/src/lib/recurring.ts.
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart' hide Split;

import 'api/myser_api.dart' hide Problem;
import 'dates.dart';
import 'forms.dart';
import 'screens/add.dart' show EntryKind;

const repeats = ['daily:1', 'weekly:1', 'weekly:2', 'monthly:1', 'monthly:3', 'monthly:6', 'yearly:1'];
const _units = {'daily': 'day', 'weekly': 'week', 'monthly': 'month', 'yearly': 'year'};

/// "monthly:3" as "Every 3 months".
String every(String? key) {
  if (key == null) return 'Doesn’t repeat';
  final [frequency, interval] = key.split(':');
  return interval == '1' ? 'Every ${_units[frequency]}' : 'Every $interval ${_units[frequency]}s';
}

/// How something repeats. `key` is frequency:interval, or null when it doesn't.
@immutable
class Repeat {
  const Repeat(this.key, {this.auto = true, this.end});
  Repeat.of(RecurringRule rule) : this('${rule.frequency.toJson()}:${rule.interval}', auto: rule.autoPost, end: rule.endDate);
  final String? key;

  /// Recorded by itself on each date, or only after asking.
  final bool auto;
  final String? end;

  RecurringInput input({RecurringTransaction? transaction, RecurringTransfer? transfer, required String start, required bool ask, required bool paused}) {
    final [frequency, interval] = key!.split(':');
    return RecurringInput(
      transaction: transaction, transfer: transfer, frequency: RecurringInputFrequency.fromJson(frequency), interval: int.parse(interval), //
      startDate: start, endDate: end, autoPost: auto && !ask, paused: paused,
    );
  }
}

/// What is recorded or will be, in one shape for both.
typedef Plan = ({EntryKind kind, String date, String account, String? to, int total, int? received, int? worth, List<Split> splits, String? payee, String? notes});

abstract final class Planned {
  static Plan of(Transaction t) => (
    kind: switch (t.kind) { TransactionKind.transfer => EntryKind.transfer, TransactionKind.income => EntryKind.income, _ => EntryKind.expense },
    date: t.date, account: t.accountId.value, to: t.toAccountId, total: t.totalMinor.value, received: t.receivedMinor, worth: t.baseTotalMinor.value, splits: t.splits, payee: t.payee, notes: t.notes,
  );

  static Plan from(RecurringRule rule, String date) {
    if (rule.transfer case final t?) {
      return (kind: EntryKind.transfer, date: date, account: t.fromAccountId.value, to: t.toAccountId.value, total: t.amountMinor.value, received: t.receivedMinor?.value ?? t.amountMinor.value, worth: t.baseTotalMinor?.value, splits: const [], payee: null, notes: t.notes);
    }
    final t = rule.transaction!;
    return (
      kind: t.kind == RecurringTransactionKind.income ? EntryKind.income : EntryKind.expense, date: date, account: t.accountId.value, to: null, //
      total: t.splits.fold(0, (sum, s) => sum + s.amountMinor.value), received: null, worth: t.baseTotalMinor?.value, splits: t.splits, payee: t.payee, notes: t.notes,
    );
  }
}

/// Chooses how often, whether to ask, and the last date.
class RepeatSheet extends ConsumerStatefulWidget {
  const RepeatSheet(this.repeat, {super.key, required this.first, required this.foreign, required this.required});
  final Repeat repeat;
  final String first;

  /// The exchange rate differs each time, so the server can't add these by itself.
  final bool foreign;
  final bool required;

  @override
  ConsumerState<RepeatSheet> createState() => _RepeatSheetState();
}

class _RepeatSheetState extends ConsumerState<RepeatSheet> {
  late String? _key = widget.repeat.key;
  late bool _auto = widget.repeat.auto;
  late String? _end = widget.repeat.end;

  @override
  Widget build(BuildContext context) {
    final early = _end != null && _end!.compareTo(widget.first) < 0;
    return Sheet(title: 'Repeat', children: [
      Wrap(spacing: 8, runSpacing: 4, children: [
        for (final r in [if (!widget.required) null, ...{...repeats, ?_key}])
          ChoiceChip(
            label: Text(every(r)), selected: r == _key, showCheckmark: false, onSelected: (_) => setState(() => _key = r),
            labelStyle: TextStyle(color: r == _key ? Theme.of(context).colorScheme.surface : null),
            color: WidgetStatePropertyAll(Theme.of(context).colorScheme.onSurface.withValues(alpha: r == _key ? 1 : 0.07)),
          ),
      ]),
      if (_key != null) ...[
        SwitchListTile(
          value: _auto && !widget.foreign, onChanged: widget.foreign ? null : (v) => setState(() => _auto = v), contentPadding: EdgeInsets.zero,
          title: const Text('Add it automatically'),
          subtitle: Text(widget.foreign ? 'You’ll be asked each time, because the exchange rate changes.' : _auto ? 'It is recorded on each date.' : 'You’ll be asked on each date.'),
        ),
        DateBox('Last date (optional)', _end, onChanged: (d) => setState(() => _end = d), clear: () => setState(() => _end = null), error: early ? 'Must not be before the first date' : null),
        if (!widget.required && widget.first.compareTo(today()) < 0) const Text('The dates from the first one until today are included.'),
      ],
      FilledButton(onPressed: early ? null : () => Navigator.pop(context, Repeat(_key, auto: _auto, end: _end)), child: const Text('Done')),
    ]);
  }
}
