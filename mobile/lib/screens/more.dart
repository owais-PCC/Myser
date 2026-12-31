import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../connection.dart';
import '../data.dart';
import '../money.dart';
import '../motion.dart';
import '../widgets.dart';
import 'new_books.dart';

/// Account balances, the other books, and signing out.
class MoreTab extends ConsumerWidget {
  const MoreTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider).value;
    final open = ref.watch(entityProvider);
    final text = Theme.of(context).textTheme;
    var order = 0;
    Widget section(String title, List<Widget> children) => Enter(order: order += 2, child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(padding: const EdgeInsets.fromLTRB(4, 20, 4, 8), child: Semantics(header: true, child: Text(title, style: text.titleSmall))),
      Card(child: Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Column(children: children))),
    ]));
    return ListView(
      padding: EdgeInsets.fromLTRB(0, MediaQuery.paddingOf(context).top, 0, dockSpace(context)),
      children: [
        const TabTitle('More'),
        Narrow(
          child: Padding(padding: const EdgeInsets.symmetric(horizontal: 16), child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            section('Accounts', [
              Loaded(ref.watch(accountsProvider), retry: () => ref.invalidate(accountsProvider), builder: (accounts) => Column(children: [
                for (final a in accounts.where((a) => a.isWallet && !a.archived))
                  ListTile(
                    leading: CategoryIcon(a.icon, a.color, fallback: Icons.account_balance_wallet_outlined),
                    title: Text(a.name),
                    subtitle: a.type.toJson() == 'liability' ? const Text('Owed') : null,
                    trailing: Text(money(a.balanceMinor.value, a.currency.value), style: text.titleMedium),
                  ),
              ])),
            ]),
            section('Books', [
              for (final e in me?.entities ?? [open])
                ListTile(
                  title: Text(e.name),
                  subtitle: Text('${e.isBusiness ? 'Business' : 'Personal'} · ${e.currency}'),
                  selected: e.id.value == open.id.value,
                  trailing: e.id.value == open.id.value ? const Icon(Icons.check, semanticLabel: 'Open now') : null,
                  onTap: () => ref.read(booksProvider.notifier).open(e),
                ),
              ListTile(
                leading: const Icon(Icons.add), title: const Text('New books'),
                onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const NewBooksScreen(first: false))),
              ),
            ]),
            section(me?.email ?? 'You', [
              ListTile(leading: const Icon(Icons.logout), title: const Text('Sign out'), onTap: ref.read(sessionProvider.notifier).signOut),
            ]),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Text('Budgets, reports, invoices and settings are on the website for now.', style: text.bodySmall, textAlign: TextAlign.center),
            ),
          ])),
        ),
      ],
    );
  }
}
