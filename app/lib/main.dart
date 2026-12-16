import 'package:flutter/material.dart';

import 'core/app_state.dart';
import 'ui/login_screen.dart';
import 'ui/shell.dart';
import 'ui/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const SmartQuestApp());
}

class SmartQuestApp extends StatefulWidget {
  const SmartQuestApp({super.key});
  @override
  State<SmartQuestApp> createState() => _SmartQuestAppState();
}

class _SmartQuestAppState extends State<SmartQuestApp> {
  final AppState app = AppState();

  @override
  void initState() {
    super.initState();
    app.boot();
  }

  @override
  void dispose() {
    app.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SMART QUEST',
      debugShowCheckedModeBanner: false,
      theme: buildTheme(Brightness.light),
      darkTheme: buildTheme(Brightness.dark),
      home: ListenableBuilder(
        listenable: app,
        builder: (context, _) {
          if (!app.booted) {
            return const Scaffold(body: Center(child: CircularProgressIndicator()));
          }
          if (app.user == null) return LoginScreen(app: app);
          return Shell(app: app);
        },
      ),
    );
  }
}
