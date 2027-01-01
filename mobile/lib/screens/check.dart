import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';
import 'accounts.dart';

const _kinds = {'expense': 'Expense', 'income': 'Income', 'transfer': 'Transfer', 'payment': 'Payment'};

/// The last day on which an account agreed with the bank, and whether it still does.
class CheckedLine extends ConsumerWidget {
  const CheckedLine(this.account, {super.key, this.onTap});
  final Account account;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scheme = Theme.of(context).colorScheme;
    final checks = ref.watch(bankChecksProvider).value;
    if (checks == null) return const SizedBox.shrink();
    final check = checks.where((c) => c.accountId.value == account.id.value).firstOrNull;
    final off = check?.differenceMinor.value ?? 0;
    return ActionChip(
      onPressed: onTap, tooltip: 'Check the balance',
      avatar: Icon(check == null ? Icons.balance_rounded : off == 0 ? Icons.check_circle_outline_rounded : Icons.warning_amber_rounded, size: 18, color: off == 0 ? scheme.primary : scheme.error),
      label: Text(check == null ? 'Check against your bank' : off == 0 ? 'Matches your bank up to ${showDate(check.date)}' : 'Changed by ${money(off.abs(), account.currency.value)} since ${showDate(check.date)}', overflow: TextOverflow.ellipsis),
    );
  }
}

/// Compares the books with what the bank says on a day, and helps to find why they differ (ADR-039). Same as web/src/components/BankCheckDialog.tsx.
class CheckPage extends ConsumerStatefulWidget {
  const CheckPage(this.account, {super.key});
  final Account account;

  @override
  ConsumerState<CheckPage> createState() => _CheckPageState();
}

class _CheckPageState extends ConsumerState<CheckPage> with Working {
  final _bank = TextEditingController();
  final _waiting = <String, BankUnseen>{};
  String? _date;

  /// The field holds what someone typed, and not what the file says.
  bool _typed = false;
  String _key = newKey();

  String get _currency => widget.account.currency.value;
  String _cash(int minor) => '${minor < 0 ? '−' : ''}${money(minor.abs(), _currency)}';

  @override
  void dispose() {
    _bank.dispose();
    super.dispose();
  }

  Future<void> _save(String date, int balance, List<BankUnseen> ticked) async {
    final ok = await work(() => ref.read(apiProvider).bank.saveBankCheck(entityId: ref.read(entityProvider).id, idempotencyKey: _key, body: BankCheckInput(
      accountId: widget.account.id, date: date, balanceMinor: SignedMinor(balance), waiting: [for (final w in ticked) w.id],
    )));
    if (ok && mounted) done('${widget.account.name} matches your bank');
  }

  @override
  Widget build(BuildContext context) {
    final a = widget.account;
    final imports = ref.watch(bankImportsProvider);
    // The day the last file ends is the one to compare.
    final stated = [for (final i in imports.value?.data ?? const <BankImport>[]) if (i.accountId.value == a.id.value && i.closingDate != null) i.closingDate!]..sort();
    final date = _date ?? stated.lastOrNull ?? today();
    final at = (account: a.id.value, date: date);
    final found = ref.watch(bankComparisonProvider(at));
    ref.listen(bankComparisonProvider(at), (_, next) {
      final says = next.value?.bankMinor;
      if (!_typed && !next.isLoading) _bank.text = says == null ? '' : toText(says, _currency);
    });
    final balance = parseMinor(_bank.text, _currency, negative: true);
    return SubPage(
      title: 'Check the balance',
      child: Loaded(imports, retry: () => ref.invalidate(bankImportsProvider), builder: (_) {
        final c = found.value;
        final ticked = [for (final w in _waiting.values) if (w.date.compareTo(date) <= 0) w];
        final later = ticked.fold(0, (n, w) => n + w.effectMinor.value);
        final expected = c == null ? null : c.booksMinor.value - later;
        final difference = balance == null || expected == null ? null : balance - expected;
        return Column(children: [
          Expanded(
            child: ListView(padding: const EdgeInsets.fromLTRB(16, 8, 16, 24), children: [
              Narrow(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
                Text(a.name, style: Theme.of(context).textTheme.titleLarge),
                DateBox('At the end of', date, onChanged: (d) => d == date ? null : setState(() {
                  _date = d;
                  _typed = false;
                  _bank.clear();
                  _key = newKey();
                })),
                TextBox('${a.type == AccountType.liability ? 'Your bank says you owe' : 'Your bank says'} ($_currency)', _bank, type: const TextInputType.numberWithOptions(decimal: true, signed: true), max: 20,
                  help: !_typed && c?.bankMinor != null ? 'From the file you imported.' : 'The closing balance on your statement.', onChanged: (_) => setState(() {
                    _typed = true;
                    _key = newKey();
                  })),
                Loaded(found, retry: () => ref.invalidate(bankComparisonProvider(at)), builder: (c) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: _result(c, date, balance, ticked, expected, later, difference))),
                Failure(error),
              ])),
            ]),
          ),
          SafeArea(
            top: false,
            child: Narrow(child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: SizedBox(width: double.infinity, child: BusyButton(
                busy: busy, onPressed: difference != 0 ? null : () => _save(date, balance!, ticked),
                child: Text(difference == 0 ? 'Mark as checked' : balance == null ? 'Enter the bank’s balance' : 'Not matching yet'),
              )),
            )),
          ),
        ]);
      }),
    );
  }

  List<Widget> _result(BankComparison c, String date, int? balance, List<BankUnseen> ticked, int? expected, int later, int? difference) {
    final scheme = Theme.of(context).colorScheme;
    final text = Theme.of(context).textTheme;
    final quiet = TextStyle(color: scheme.onSurfaceVariant);
    Widget row(String label, int minor) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(spacing: 12, children: [Expanded(child: Text(label, style: quiet)), AtEnd(child: Text(_cash(minor), style: text.titleSmall?.copyWith(fontFeatures: const [FontFeature.tabularFigures()])))]),
    );
    // What was ticked stays, also once a set balance covers it.
    final entries = [...c.unseen, for (final w in ticked) if (!c.unseen.any((u) => u.id.value == w.id.value)) w];
    return [
      Section(padded: true, inset: 0, children: [
        row('Your books say', c.booksMinor.value),
        if (ticked.isNotEmpty) row('Without what isn’t at the bank yet', expected!),
        if (balance != null) row('Your bank says', balance),
        if (difference != null) ...[
          const Divider(height: 20),
          AnimatedSwitcher(
            duration: still(context) ? Duration.zero : const Duration(milliseconds: 260),
            child: Row(key: ValueKey(difference == 0), spacing: 10, children: [
              Icon(difference == 0 ? Icons.check_circle_rounded : Icons.warning_amber_rounded, color: difference == 0 ? MoneyColors.of(context).moneyIn : scheme.error),
              Expanded(child: Text(difference == 0 ? 'They match' : 'Your bank has ${money(difference.abs(), _currency)} ${difference > 0 ? 'more' : 'less'}', style: text.titleMedium)),
            ]),
          ),
        ],
      ]),
      if (difference != 0 && c.openLines > 0)
        Section(padded: true, inset: 0, children: [
          Text('${c.openLines == 1 ? '1 line from your statement is' : '${c.openLines} lines from your statement are'} still to review. ${difference != null && c.openMinor.value == difference ? 'That explains all of it.' : 'Go through them first.'}'),
          Align(alignment: Alignment.centerRight, child: TextButton(onPressed: () => Navigator.pop(context), child: const Text('Review'))),
        ]),
      if (entries.isNotEmpty && (difference != 0 || ticked.isNotEmpty)) ...[
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 4),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('In your books, but on no statement', style: text.titleMedium),
            Text('Tick what your bank doesn’t have yet, such as a cheque. Something here twice, or by mistake? Delete it under Transactions.', style: quiet),
          ]),
        ),
        Section(inset: 0, children: [
          for (final x in entries)
            CheckboxListTile(
              value: _waiting.containsKey(x.id.value), controlAffinity: ListTileControlAffinity.leading,
              onChanged: busy ? null : (on) {
                HapticFeedback.selectionClick();
                setState(() {
                  on! ? _waiting[x.id.value] = x : _waiting.remove(x.id.value);
                  _key = newKey();
                });
              },
              title: Text(x.label ?? _kinds[x.kind.toJson()]!, maxLines: 1, overflow: TextOverflow.ellipsis),
              subtitle: Text('${showDate(x.date)}${difference != null && difference != 0 && x.effectMinor.value == -difference && !_waiting.containsKey(x.id.value) ? ' · exactly the difference' : ''}'),
              secondary: AtEnd(child: Text('${x.effectMinor.value > 0 ? '+' : '−'}${money(x.effectMinor.value.abs(), _currency)}')),
            ),
        ]),
      ],
      if (difference != null && difference != 0)
        Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: Text('Can’t find it? You can record the difference. It won’t count as income or spending.', style: quiet)),
          TextButton(onPressed: () => openSheet<void>(context, (_) => BalanceForm(widget.account, date: date, minor: balance! + later)), child: const Text('Record the difference')),
        ]),
    ];
  }
}
