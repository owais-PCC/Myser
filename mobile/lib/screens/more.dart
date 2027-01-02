import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../browser.dart';
import '../connection.dart';
import '../data.dart';
import '../forms.dart';
import '../widgets.dart';
import 'accounts.dart';
import 'bank.dart';
import 'budgets.dart';
import 'contacts.dart';
import 'new_books.dart';
import 'recurring.dart';
import 'reports.dart';
import 'settings.dart';

/// Everything that has no tab of its own.
class MoreTab extends ConsumerWidget {
  const MoreTab({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(meProvider).value;
    final open = ref.watch(entityProvider);
    final scheme = Theme.of(context).colorScheme;
    Widget to(IconData icon, String label, Widget page) => ListTile(
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
      leading: Container(width: 44, height: 44, decoration: BoxDecoration(color: scheme.primaryContainer, borderRadius: BorderRadius.circular(16)), child: Icon(icon, size: 22, color: scheme.onPrimaryContainer)),
      title: Text(label), trailing: Icon(Icons.chevron_right_rounded, color: scheme.onSurfaceVariant), onTap: () => openPage<void>(context, page),
    );
    return ListView(
      padding: EdgeInsets.fromLTRB(0, MediaQuery.paddingOf(context).top, 0, dockSpace(context)),
      children: [
        const TabTitle('More'),
        Narrow(
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const SizedBox(height: 8),
            Section(children: [
              // Someone who only sees their own entries has no use for the rest (ADR-049).
              if (!open.ownOnly) ...[
                to(Icons.account_balance_wallet_outlined, 'Accounts', const AccountsPage()),
                to(Icons.account_balance_outlined, 'Bank statements', const BankPage()),
                if (open.isBusiness) to(Icons.savings_outlined, 'Budgets', const SubPage(title: 'Budgets', child: BudgetsView(tab: false))),
                to(Icons.event_repeat_rounded, 'Recurring', const RecurringPage()),
                to(Icons.bar_chart_rounded, 'Reports', const ReportsPage()),
                if (open.isBusiness) to(Icons.people_outline_rounded, 'Customers and vendors', const ContactsPage()),
                to(Icons.category_outlined, 'Categories', const CategoriesPage()),
              ],
              to(Icons.settings_outlined, 'Settings and members', const SettingsPage()),
            ]),
            Section(title: 'Books', order: 2, children: [
              for (final e in me?.entities ?? [open])
                ListTile(
                  title: Text(e.name),
                  subtitle: Text('${e.isBusiness ? 'Business' : 'Personal'} · ${e.currency}'),
                  selected: e.id.value == open.id.value,
                  trailing: e.id.value == open.id.value ? const Icon(Icons.check, semanticLabel: 'Open now') : null,
                  onTap: () => ref.read(booksProvider.notifier).open(e),
                ),
              ListTile(leading: const Icon(Icons.add), title: const Text('New books'), onTap: () => openPage<void>(context, const NewBooksScreen(first: false))),
            ]),
            Section(title: me?.email ?? 'You', order: 4, children: [
              if (canInstall) const ListTile(leading: Icon(Icons.add_to_home_screen_rounded), title: Text('Put Myserly on your home screen'), onTap: showInstall),
              ListTile(leading: const Icon(Icons.logout), title: const Text('Sign out'), onTap: ref.read(sessionProvider.notifier).signOut),
            ]),
          ]),
        ),
      ],
    );
  }
}
