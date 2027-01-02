import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../api/myser_api.dart' hide Problem;
import '../connection.dart';
import '../data.dart';
import '../dates.dart';
import '../forms.dart';
import '../money.dart';
import '../recurring.dart';
import '../theme.dart';
import '../widgets.dart';
import 'add.dart';

/// Rent, salary, subscriptions: what repeats, and the dates that wait for the user (ADR-024).
class RecurringPage extends ConsumerWidget {
  const RecurringPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final can = ref.watch(entityProvider).canPost;
    void add() => openPage<void>(context, const AddScreen(repeating: true));
    // Next date first, then the paused ones, then the ended ones.
    String order(RecurringRule r) => r.nextDate == null ? '3' : r.paused ? '2' : '1${r.nextDate}';
    return SubPage(
      title: 'Recurring',
      button: can ? AddButton('Add recurring', onPressed: add) : null,
      child: RefreshIndicator(
        onRefresh: () => ref.refresh(recurringProvider.future).then((_) {}, onError: (_) {}),
        child: ListView(
          padding: const EdgeInsets.only(bottom: 104), physics: const AlwaysScrollableScrollPhysics(),
          children: [
            Narrow(
              child: Loaded(ref.watch(recurringProvider), retry: () => ref.invalidate(recurringProvider), builder: (all) {
                final rules = [...all]..sort((a, b) => order(a).compareTo(order(b)));
                final waiting = [for (final r in rules) for (final w in r.waiting) (r, w)]..sort((a, b) => a.$2.dueDate.compareTo(b.$2.dueDate));
                if (rules.isEmpty) return const Nothing('Nothing repeats yet', icon: Icons.event_repeat_rounded, text: 'Add rent, salary, subscriptions or a monthly transfer to savings once, and Myserly records them on time.');
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  if (waiting.isNotEmpty) Section(title: 'Waiting for you', children: [for (final (r, w) in waiting) _Waiting(r, w, key: ValueKey('${r.id.value} ${w.dueDate}'))]),
                  Section(title: waiting.isEmpty ? null : 'All', order: 2, children: [for (final r in rules) RuleRow(r, onTap: () => openPage<void>(context, AddScreen(rule: r)))]),
                ]);
              }),
            ),
          ],
        ),
      ),
    );
  }
}

({String name, String? icon, String? color, String amount, bool income, bool foreign}) _describe(RecurringRule rule, Map<String, Account> accounts, String base) {
  final p = Planned.from(rule, rule.startDate);
  final transfer = p.kind == EntryKind.transfer;
  final category = accounts[p.splits.firstOrNull?.categoryId.value];
  final more = p.splits.length > 1 ? ' +${p.splits.length - 1}' : '';
  return (
    name: transfer ? '${accounts[p.account]?.name ?? ''} → ${accounts[p.to]?.name ?? ''}' : p.payee ?? '${category?.name ?? ''}$more', icon: transfer ? '⇄' : category?.icon, color: category?.color,
    amount: '${switch (p.kind) { EntryKind.income => '+', EntryKind.expense => '−', _ => '' }}${money(p.total, accounts[p.account]?.currency.value ?? base)}', income: p.kind == EntryKind.income,
    foreign: [p.account, ?p.to].any((id) => accounts[id]?.currency.value != base),
  );
}

/// One thing that repeats, in a list.
class RuleRow extends ConsumerWidget {
  const RuleRow(this.rule, {super.key, required this.onTap});
  final RecurringRule rule;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final entity = ref.watch(entityProvider);
    final d = _describe(rule, ref.watch(accountByIdProvider), entity.currency);
    final resting = rule.paused || rule.nextDate == null;
    final quiet = Theme.of(context).colorScheme.onSurfaceVariant;
    return ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2), leading: CategoryIcon(d.icon, d.color), title: Text(d.name, maxLines: 1, overflow: TextOverflow.ellipsis),
      subtitle: Text([
        every('${rule.frequency.toJson()}:${rule.interval}'), rule.nextDate == null ? 'Ended' : rule.paused ? 'Paused' : 'Next ${showDate(rule.nextDate!)}', if (!rule.autoPost && !resting) 'Asks first', //
      ].join(' · ')),
      trailing: AtEnd(child: Text(d.amount, style: Theme.of(context).textTheme.titleMedium?.copyWith(color: resting ? quiet : d.income ? MoneyColors.of(context).moneyIn : null, fontFeatures: const [FontFeature.tabularFigures()]))),
      onTap: entity.canPost ? onTap : null,
    );
  }
}

class _Waiting extends ConsumerStatefulWidget {
  const _Waiting(this.rule, this.date, {super.key});
  final RecurringRule rule;
  final RecurringRuleWaitingItem date;

  @override
  ConsumerState<_Waiting> createState() => _WaitingState();
}

class _WaitingState extends ConsumerState<_Waiting> with Working {
  final _key = newKey();

  Future<void> _do(String message, Future<void> Function(MyserApi api, Id books) action) async {
    final messenger = ScaffoldMessenger.of(context);
    if (await work(() => action(ref.read(apiProvider), ref.read(entityProvider).id))) say(messenger, message);
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final _Waiting(:rule, :date) = widget;
    final d = _describe(rule, ref.watch(accountByIdProvider), entity.currency);
    final small = FilledButton.styleFrom(minimumSize: const Size(64, 42), textStyle: const TextStyle(fontFamily: 'Geist', fontWeight: FontWeight.w600));
    // As planned isn't good enough when it failed before, or when the exchange rate has to be entered.
    final asPlanned = date.problem == null && !d.foreign;
    void review() => openPage<void>(context, AddScreen(rule: rule, due: date.dueDate));
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 8, children: [
        Row(spacing: 12, children: [
          CategoryIcon(d.icon, d.color),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(d.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.titleMedium),
            Text(showDay(date.dueDate), style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ])),
          AtEnd(child: Text(d.amount, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontFeatures: const [FontFeature.tabularFigures()]))),
        ]),
        if (date.problem != null) Text('Couldn’t be added automatically: ${date.problem}', style: TextStyle(color: Theme.of(context).colorScheme.error)),
        Failure(error),
        if (entity.canPost)
          OverflowBar(alignment: MainAxisAlignment.end, spacing: 8, children: [
            TextButton(onPressed: busy ? null : () => _do('Skipped', (api, books) => api.recurring.skipRecurringDate(entityId: books, recurringId: rule.id, dueDate: date.dueDate)), child: const Text('Skip')),
            if (asPlanned) OutlinedButton(style: OutlinedButton.styleFrom(minimumSize: const Size(64, 42)), onPressed: busy ? null : review, child: const Text('Edit')),
            FilledButton(
              style: small,
              onPressed: busy ? null : !asPlanned ? review : () => _do('Added', (api, books) => api.recurring.confirmRecurringDate(entityId: books, recurringId: rule.id, dueDate: date.dueDate, idempotencyKey: _key, body: const RecurringConfirm())),
              child: Text(asPlanned ? 'Add' : 'Review'),
            ),
          ]),
      ]),
    );
  }
}
