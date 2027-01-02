import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data.dart';
import '../documents.dart';
import '../forms.dart';
import '../motion.dart';
import '../receipts.dart';
import '../theme.dart';
import 'add.dart';
import 'budgets.dart';
import 'document_edit.dart';
import 'documents.dart';
import 'more.dart';
import 'new.dart';
import 'overview.dart';
import 'transactions.dart';

/// The third tab is what each kind of books is opened for most. Invoices aren't shown to someone who only sees their own entries.
List<(IconData, String, Widget)> _tabsOf(bool business) => [
  (Icons.donut_large_rounded, 'Overview', const OverviewTab()), (Icons.swap_vert_rounded, 'Transactions', const TransactionsTab()), //
  business ? (Icons.receipt_long_rounded, 'Invoices', const DocumentsTab()) : (Icons.savings_rounded, 'Budgets', const BudgetsView()), (Icons.more_horiz_rounded, 'More', const MoreTab()),
];

/// The tabs, and the dock that floats over them with the button to add something.
class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  int _tab = 0;
  /// Waiting receipts this has asked about since the app was opened. The overview still shows them.
  final _asked = <String>{};
  late final _change = AnimationController(vsync: this, duration: const Duration(milliseconds: 380), value: 1);
  late final _shown = CurvedAnimation(parent: _change, curve: settle);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_shared());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _shown.dispose();
    _change.dispose();
    super.dispose();
  }

  /// Shows what was added elsewhere, for example on the website, when coming back to the app.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    refreshBooks(ref.invalidate);
    unawaited(_shared());
  }

  /// Asks about the receipts shared from other apps, one after the other. Closing one leaves it for later.
  Future<void> _shared() async {
    ref.invalidate(waitingProvider);
    while (mounted) {
      final next = (await ref.read(waitingProvider.future)).where((r) => !_asked.contains(r.path)).firstOrNull;
      // Never on top of something the person is in the middle of.
      if (next == null || !mounted || !ref.read(entityProvider).canPost || !(ModalRoute.of(context)?.isCurrent ?? true)) return;
      _asked.add(next.path);
      final saved = await checkReceipt(context, next);
      if (!saved) return;
    }
  }

  void _open(int tab) {
    if (tab == _tab) return;
    unawaited(HapticFeedback.selectionClick());
    setState(() => _tab = tab);
    if (!still(context)) unawaited(_change.forward(from: 0));
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    final business = entity.isBusiness && !entity.ownOnly;
    final tabs = _tabsOf(business);
    final document = ref.watch(documentTypeProvider);
    final invoicing = business && _tab == 2;
    return Scaffold(
      extendBody: true,
      body: FadeTransition(
        opacity: _shown,
        child: ScaleTransition(
          scale: _shown.drive(Tween(begin: 0.98, end: 1)),
          child: IndexedStack(index: _tab, children: [
            for (final (i, (_, _, tab)) in tabs.indexed) TickerMode(enabled: i == _tab, child: tab),
          ]),
        ),
      ),
      bottomNavigationBar: _Dock(
        tabs: tabs, tab: _tab, onTab: _open,
        add: !entity.canPost ? null : invoicing ? (label: 'New ${words(document).lower}', page: DocumentEdit(type: document)) : business ? (label: 'Add something new', page: null) : (label: 'Add', page: const AddScreen()),
      ),
    );
  }
}

class _Dock extends StatelessWidget {
  const _Dock({required this.tabs, required this.tab, required this.onTab, required this.add});
  final List<(IconData, String, Widget)> tabs;
  final int tab;
  final ValueChanged<int> onTab;

  /// What the button adds, if this person may add anything.
  /// Without a page it opens the menu of everything there is to add.
  final ({String label, Widget? page})? add;

  @override
  Widget build(BuildContext context) {
    final time = still(context) ? Duration.zero : const Duration(milliseconds: 420);
    final dock = MoneyColors.of(context).dock;
    Widget name(int i, String label) => i != tab ? const SizedBox(height: 20) : Padding(
      padding: const EdgeInsets.only(left: 8),
      child: Text(label, maxLines: 1, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600)),
    );
    final shadow = [BoxShadow(color: Colors.black.withValues(alpha: 0.22), blurRadius: 24, offset: const Offset(0, 8))];
    return SafeArea(
      minimum: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      child: MediaQuery.withClampedTextScaling(
        maxScaleFactor: 1.2,
        child: Row(mainAxisAlignment: MainAxisAlignment.center, spacing: 10, children: [
          Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: Container(
            height: 64, padding: const EdgeInsets.all(6),
            decoration: BoxDecoration(color: dock, borderRadius: BorderRadius.circular(32), boxShadow: shadow),
            child: Row(mainAxisSize: MainAxisSize.min, children: [
              for (final (i, (icon, label, _)) in tabs.indexed)
                Tooltip(
                  message: label, excludeFromSemantics: true,
                  child: Springy(
                    label: label, selected: i == tab, onTap: () => onTab(i),
                    child: ExcludeSemantics(
                      child: AnimatedContainer(
                        duration: time, curve: settle, height: 52, padding: const EdgeInsets.symmetric(horizontal: 15), alignment: Alignment.center,
                        decoration: BoxDecoration(color: Colors.white.withValues(alpha: i == tab ? 0.16 : 0), borderRadius: BorderRadius.circular(26)),
                        child: Row(mainAxisSize: MainAxisSize.min, children: [
                          Icon(icon, size: 22, color: Colors.white.withValues(alpha: i == tab ? 1 : 0.72)),
                          if (still(context)) name(i, label) else AnimatedSize(duration: time, curve: settle, alignment: Alignment.centerLeft, child: name(i, label)),
                        ]),
                      ),
                    ),
                  ),
                ),
            ]),
          ))),
          if (add case final add?)
            Builder(builder: (context) {
              final color = Theme.of(context).colorScheme.primary;
              return Tooltip(
                message: add.label, excludeFromSemantics: true,
                child: Springy(
                  label: add.label, depth: 0.86,
                  onTap: () {
                    final box = context.findRenderObject()! as RenderBox;
                    unawaited(HapticFeedback.lightImpact());
                    if (add.page == null) return unawaited(openSheet<void>(context, (_) => const NewMenu()));
                    unawaited(Navigator.push(context, OpenFrom<void>(box.localToGlobal(Offset.zero) & box.size, (_) => add.page!, color: color, still: still(context))));
                  },
                  child: Container(
                    width: 64, height: 64, decoration: BoxDecoration(color: color, shape: BoxShape.circle, boxShadow: shadow),
                    child: const Icon(Icons.add_rounded, color: Colors.white, size: 30),
                  ),
                ),
              );
            }),
        ]),
      ),
    );
  }
}
