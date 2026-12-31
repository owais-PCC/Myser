import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../connection.dart';
import '../widgets.dart';

class SignInScreen extends ConsumerStatefulWidget {
  const SignInScreen({super.key});

  @override
  ConsumerState<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends ConsumerState<SignInScreen> {
  bool _busy = false;
  Object? _error;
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
    final text = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: Narrow(
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: 12, children: [
                Align(alignment: Alignment.centerLeft, child: Image.asset('assets/icon.png', width: 56, excludeFromSemantics: true)),
                const SizedBox(height: 8),
                Text('Know where your money goes', style: text.headlineMedium),
                Text('Sign in, or create an account the same way.', style: text.bodyLarge),
                const SizedBox(height: 12),
                BusyButton(busy: _busy, onPressed: () => _run((s) => s.signInWith('google')), child: const Text('Continue with Google')),
                Failure(_error),
                if (isLocal) ...[
                  const Divider(height: 32),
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
      ),
    );
  }
}
