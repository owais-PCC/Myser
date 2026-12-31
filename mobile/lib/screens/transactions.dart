import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data.dart';
import '../dates.dart';
import '../motion.dart';
import '../widgets.dart';

/// Everything recorded, by day, newest first.
class TransactionsTab extends ConsumerWidget {
  const TransactionsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
    // Only what is on the screen at first rises into place, not what scrolls into view later.
    final opened = DateTime.now();
    return RefreshIndicator(
      onRefresh: () async {
        refreshBooks(ref.invalidate);
        await ref.read(transactionsProvider.future).then((_) {}, onError: (_) {});
      },
      child: Loaded(ref.watch(transactionsProvider), retry: () => ref.invalidate(transactionsProvider), builder: (page) {
        final items = page.items;
        return NotificationListener<ScrollNotification>(
          onNotification: (n) {
            if (n.metrics.extentAfter < 600) unawaited(ref.read(transactionsProvider.notifier).more());
            return false;
          },
          child: ListView.builder(
            padding: EdgeInsets.only(top: MediaQuery.paddingOf(context).top, bottom: dockSpace(context)),
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: items.length + 2,
            itemBuilder: (context, index) {
              if (index == 0) return const TabTitle('Transactions');
              final i = index - 1;
              if (i == items.length) {
                if (items.isEmpty) return const Padding(padding: EdgeInsets.all(32), child: Text('Nothing recorded yet', textAlign: TextAlign.center));
                return page.next == null ? const SizedBox.shrink() : TextButton(onPressed: ref.read(transactionsProvider.notifier).more, child: const Text('Show more'));
              }
              final t = items[i];
              final row = Narrow(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (i == 0 || items[i - 1].date != t.date)
                    Padding(padding: const EdgeInsets.fromLTRB(20, 20, 20, 4), child: Semantics(header: true, child: Text(showDay(t.date), style: text.titleSmall?.copyWith(color: Theme.of(context).colorScheme.onSurfaceVariant)))),
                  TransactionRow(t),
                ]),
              );
              return i < 12 && DateTime.now().difference(opened).inMilliseconds < 500 ? Enter(order: i, child: row) : row;
            },
          ),
        );
      }),
    );
  }
}
