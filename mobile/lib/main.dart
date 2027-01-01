import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:intl/intl.dart';
import 'package:material_ui/material_ui.dart';

import 'connection.dart';
import 'data.dart';
import 'motion.dart';
import 'screens/home.dart';
import 'screens/new_books.dart';
import 'screens/sign_in.dart';
import 'theme.dart';
import 'widgets.dart';

Future<void> main() async {
  final binding = WidgetsFlutterBinding.ensureInitialized();
  await useLocale(binding.platformDispatcher.locale);
  // Failed requests are retried by the person, who sees why they failed.
  runApp(ProviderScope(retry: (_, _) => null, child: const MyserlyApp()));
}

/// Dates and numbers are written the way the phone is set to. The words are English for now.
Future<void> useLocale(Locale locale) async {
  await initializeDateFormatting();
  bool known(String name) => NumberFormat.localeExists(name) && DateFormat.localeExists(name);
  final name = Intl.canonicalizedLocale(locale.toLanguageTag());
  // English without rules of its own, as in Pakistan, writes dates the British way.
  Intl.defaultLocale = [name, if (locale.languageCode == 'en') 'en_GB' else locale.languageCode, 'en_US'].firstWhere(known);
}

class MyserlyApp extends StatelessWidget {
  const MyserlyApp({super.key});

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Myserly',
    debugShowCheckedModeBanner: false,
    theme: theme(Brightness.light),
    darkTheme: theme(Brightness.dark),
    navigatorObservers: [_Quiet()],
    home: const _Gate(),
  );
}

/// Sign-in, then the first set of books, then the app.
class _Gate extends ConsumerWidget {
  const _Gate();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Dialogs and pages on top belong to the person who was signed in.
    ref.listen(sessionProvider, (before, now) {
      if (before?.value != null && now.value == null) Navigator.of(context).popUntil((route) => route.isFirst);
    });
    final session = ref.watch(sessionProvider);
    if (session.isLoading) return const _Opening();
    if (session.value == null) return const SignInScreen();
    return switch (ref.watch(booksProvider)) {
      AsyncValue(hasValue: true, value: null) => const NewBooksScreen(first: true),
      AsyncValue(hasValue: true) => const HomeScreen(),
      AsyncValue(:final error?) => Scaffold(
        body: SafeArea(
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            LoadError(error, retry: () => ref.invalidate(meProvider)),
            TextButton(onPressed: ref.read(sessionProvider.notifier).signOut, child: const Text('Sign out')),
          ]),
        ),
      ),
      _ => const _Opening(),
    };
  }
}

class _Opening extends StatelessWidget {
  const _Opening();

  @override
  Widget build(BuildContext context) => const Scaffold(body: LivingLight(Mood.forest, child: Center(child: Mark(size: 72))));
}

/// "Saved" from the page before would stand on top of the buttons of the next one.
class _Quiet extends NavigatorObserver {
  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    final context = previousRoute == null ? null : navigator?.context;
    if (context != null) ScaffoldMessenger.maybeOf(context)?.hideCurrentSnackBar();
  }
}
