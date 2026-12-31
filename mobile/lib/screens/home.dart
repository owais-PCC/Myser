import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../data.dart';
import 'add.dart';
import 'more.dart';
import 'overview.dart';
import 'transactions.dart';

/// The tabs, and the button to add something.
class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> with WidgetsBindingObserver {
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Shows what was added elsewhere, for example on the website, when coming back to the app.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) refreshBooks(ref.invalidate);
  }

  @override
  Widget build(BuildContext context) {
    final entity = ref.watch(entityProvider);
    return Scaffold(
      appBar: AppBar(title: Text(entity.name, overflow: TextOverflow.ellipsis)),
      body: IndexedStack(index: _tab, children: const [OverviewTab(), TransactionsTab(), MoreTab()]),
      floatingActionButton: entity.canPost && _tab < 2
          ? FloatingActionButton.extended(
              onPressed: () => Navigator.push(context, MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => const AddScreen())),
              icon: const Icon(Icons.add), label: const Text('Add'),
            )
          : null,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), selectedIcon: Icon(Icons.home), label: 'Overview'),
          NavigationDestination(icon: Icon(Icons.swap_horiz), label: 'Transactions'),
          NavigationDestination(icon: Icon(Icons.more_horiz), label: 'More'),
        ],
      ),
    );
  }
}
