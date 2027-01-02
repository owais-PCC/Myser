import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../browser.dart';
import '../connection.dart';
import '../motion.dart';
import '../theme.dart';
import '../widgets.dart';

class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  bool _busy = false;
  // In a browser, signing in leaves the app and comes back.
  late Object? _error = switch (kIsWeb ? takeSignInError() : null) {
    null || 'access_denied' => null,
    _ => const Problem('Sign-in failed. Try again.'),
  };
  final _email = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function(Session session) action) async {
    setState(() {
        _busy = true;
        _error = null;
      });
    try {
      await action(ref.read(sessionProvider.notifier));
    } catch (error) {
      _error = error;
    }
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    // White text on the light, whatever the phone is set to.
    return Theme(
      data: theme(Brightness.dark),
      child: Builder(builder: (context) {
        final text = Theme.of(context).textTheme;
        return AnnotatedRegion(
          value: SystemUiOverlayStyle.light,
          child: Scaffold(
            body: LivingLight(
              Mood.forest,
              child: SafeArea(
                child: LayoutBuilder(builder: (context, box) => SingleChildScrollView(
                  child: Container(
                    constraints: BoxConstraints(minHeight: box.maxHeight), alignment: Alignment.bottomCenter,
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Narrow(
                        child: Column(mainAxisAlignment: MainAxisAlignment.end, crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 14, children: [
                          const Align(alignment: Alignment.centerLeft, child: Mark(size: 60)),
                          const SizedBox(height: 12),
                          Enter(order: 6, child: Text('Know where your money goes', style: text.displayMedium?.copyWith(height: 1.05, color: Colors.white))),
                          Enter(order: 8, child: Text('Sign in, or create an account the same way.', style: text.bodyLarge)),
                          const SizedBox(height: 16),
                          Enter(
                            order: 10,
                            // The colours, letters and sign are those Google asks for.
                            child: Theme(
                              data: Theme.of(context).copyWith(filledButtonTheme: FilledButtonThemeData(style: Theme.of(context).filledButtonTheme.style?.copyWith(
                                backgroundColor: const WidgetStatePropertyAll(Colors.white), foregroundColor: const WidgetStatePropertyAll(Color(0xff1f1f1f)),
                                textStyle: const WidgetStatePropertyAll(TextStyle(fontFamily: 'Roboto', fontSize: 16, fontWeight: FontWeight.w500)),
                              ))),
                              child: SizedBox(width: double.infinity, child: BusyButton(busy: _busy, onPressed: () => _run((s) => s.signInWith('google')), child: Row(mainAxisAlignment: MainAxisAlignment.center, spacing: 12, children: [
                                Image.asset('assets/google.png', width: 20, height: 20, excludeFromSemantics: true),
                                const Flexible(child: Text('Continue with Google')),
                              ]))),
                            ),
                          ),
                          if (_error != null)
                            DecoratedBox(
                              decoration: BoxDecoration(color: Theme.of(context).colorScheme.surface, borderRadius: BorderRadius.circular(18)),
                              child: Padding(padding: const EdgeInsets.all(14), child: Failure(_error)),
                            ),
                          const LegalLinks(),
                          if (isLocal) ...[
                            const Text('Local development only. Any email works.'),
                            TextField(controller: _email, keyboardType: TextInputType.emailAddress, decoration: const InputDecoration(labelText: 'Email')),
                            TextField(controller: _password, obscureText: true, decoration: const InputDecoration(labelText: 'Password')),
                            Row(spacing: 12, children: [
                              for (final create in [false, true])
                                Expanded(child: OutlinedButton(
                                  onPressed: _busy ? null : () => _run((s) => s.signInLocally(_email.text, _password.text, create: create)),
                                  child: Text(create ? 'Create account' : 'Sign in'),
                                )),
                            ]),
                          ],
                        ]),
                      ),
                    ),
                  ),
                )),
              ),
            ),
          ),
        );
      }),
    );
  }
}
