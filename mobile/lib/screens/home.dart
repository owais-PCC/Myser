import 'dart:async';

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data.dart';
import '../motion.dart';
import '../theme.dart';
import 'add.dart';
import 'more.dart';
import 'overview.dart';
import 'transactions.dart';

const _tabs = [(Icons.donut_large_rounded, 'Overview'), (Icons.swap_vert_rounded, 'Transactions'), (Icons.more_horiz_rounded, 'More')];

/// The tabs, and the dock that floats over them with the button to add something.
class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  int _tab = 0;
  late final _change = AnimationController(vsync: this, duration: const Duration(milliseconds: 380), value: 1);
  late final _shown = CurvedAnimation(parent: _change, curve: settle);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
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
    if (state == AppLifecycleState.resumed) refreshBooks(ref.invalidate);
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
    return Scaffold(
      extendBody: true,
      body: FadeTransition(
        opacity: _shown,
        child: ScaleTransition(
          scale: _shown.drive(Tween(begin: 0.98, end: 1)),
          child: IndexedStack(index: _tab, children: [
            for (final (i, tab) in const [OverviewTab(), TransactionsTab(), MoreTab()].indexed) TickerMode(enabled: i == _tab, child: tab),
          ]),
        ),
      ),
      bottomNavigationBar: _Dock(tab: _tab, onTab: _open, canAdd: entity.canPost),
    );
  }
}

class _Dock extends StatelessWidget {
  const _Dock({required this.tab, required this.onTab, required this.canAdd});
  final int tab;
  final ValueChanged<int> onTab;
  final bool canAdd;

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
              for (final (i, (icon, label)) in _tabs.indexed)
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
          if (canAdd)
            Builder(builder: (context) {
              final color = Theme.of(context).colorScheme.primary;
              return Tooltip(
                message: 'Add', excludeFromSemantics: true,
                child: Springy(
                  label: 'Add', depth: 0.86,
                  onTap: () {
                    final box = context.findRenderObject()! as RenderBox;
                    unawaited(HapticFeedback.lightImpact());
                    unawaited(Navigator.push(context, OpenFrom<void>(box.localToGlobal(Offset.zero) & box.size, (_) => const AddScreen(), color: color, still: still(context))));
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
