import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/app_state.dart';

class LoginScreen extends StatefulWidget {
  final AppState app;
  const LoginScreen({super.key, required this.app});
  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _u = TextEditingController();
  final _p = TextEditingController();
  late final TextEditingController _s = TextEditingController(text: Api.baseUrl.contains('example.invalid') || Api.baseUrl.contains('10.0.2.2') ? '' : Api.baseUrl);
  bool _busy = false;
  String? _error;

  Future<void> _go() async {
    if (_u.text.trim().isEmpty || _p.text.isEmpty) {
      setState(() => _error = 'Enter your username and password');
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await widget.app.setServerUrl(_s.text);
      await widget.app.login(_u.text, _p.text);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.isNetwork ? 'You need an internet connection for the first sign-in.' : e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'Something went wrong. Please try again.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _u.dispose();
    _p.dispose();
    _s.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Column(mainAxisSize: MainAxisSize.min, children: [
                const Text('🧭', style: TextStyle(fontSize: 64)),
                Text('SMART QUEST', style: t.headlineMedium?.copyWith(fontWeight: FontWeight.w900)),
                Text('LEARN • PLAY • ACHIEVE • REWARD', style: t.labelMedium),
                const SizedBox(height: 28),
                TextField(
                  controller: _u,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.next,
                  decoration: const InputDecoration(labelText: 'Username', prefixIcon: Icon(Icons.person)),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _s,
                  keyboardType: TextInputType.url,
                  autocorrect: false,
                  enableSuggestions: false,
                  textInputAction: TextInputAction.next,
                  decoration: const InputDecoration(labelText: 'Server address', hintText: 'https://nama-server.ts.net', prefixIcon: Icon(Icons.cloud)),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _p,
                  obscureText: true,
                  onSubmitted: (_) => _go(),
                  decoration: const InputDecoration(labelText: 'Password', prefixIcon: Icon(Icons.lock)),
                ),
                if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error))),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(onPressed: _busy ? null : _go, child: Text(_busy ? 'Signing in…' : 'Sign in')),
                ),
                const SizedBox(height: 18),
                Text('Accounts are created by your administrator. Ask them for a username and password.', textAlign: TextAlign.center, style: t.bodySmall),
              ]),
            ),
          ),
        ),
      ),
    );
  }
}
