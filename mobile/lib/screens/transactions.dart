import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data.dart';
import '../dates.dart';
import '../widgets.dart';

/// Everything recorded, by day, newest first.
class TransactionsTab extends ConsumerWidget {
  const TransactionsTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final text = Theme.of(context).textTheme;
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
            padding: const EdgeInsets.only(bottom: 96),
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: items.length + 1,
            itemBuilder: (context, i) {
              if (i == items.length) {
                if (items.isEmpty) return const Padding(padding: EdgeInsets.all(32), child: Text('Nothing recorded yet', textAlign: TextAlign.center));
                return page.next == null ? const SizedBox.shrink() : TextButton(onPressed: ref.read(transactionsProvider.notifier).more, child: const Text('Show more'));
              }
              final t = items[i];
              return Narrow(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (i == 0 || items[i - 1].date != t.date)
                    Padding(padding: const EdgeInsets.fromLTRB(16, 16, 16, 4), child: Semantics(header: true, child: Text(showDay(t.date), style: text.titleSmall))),
                  TransactionRow(t),
                ]),
              );
            },
          ),
        );
      }),
    );
  }
}
