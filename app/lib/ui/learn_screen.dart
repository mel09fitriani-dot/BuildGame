import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';
import '../core/engine.dart';
import 'quiz_screen.dart';
import 'widgets.dart';

class LearnScreen extends StatelessWidget {
  final AppState app;
  const LearnScreen({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        return ListView(padding: const EdgeInsets.all(16), physics: const AlwaysScrollableScrollPhysics(), children: [
          SyncBanner(app: app),
          Text('Learn', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
          Text('${gradeTitle(app.grade)} • ${app.questionCount} questions on this phone'),
          if (app.questionCount == 0)
            const Padding(
              padding: EdgeInsets.only(top: 8),
              child: Text('Connect to the internet once so the question bank can be downloaded. After that everything works offline.'),
            ),
          const SizedBox(height: 8),
          for (final m in kModules)
            Card(
              child: ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                leading: CircleAvatar(backgroundColor: Color(m.colorValue), child: Text(m.emoji, style: const TextStyle(fontSize: 20))),
                title: Text(m.title, style: const TextStyle(fontWeight: FontWeight.w700)),
                subtitle: Text('${m.subtitle}\nAdapts to your level • 8 questions • +2 SP per new correct answer'),
                isThreeLine: true,
                trailing: const Icon(Icons.play_circle_fill),
                onTap: () => launchQuiz(context, app, module: m.id, kind: 'practice', count: QuizSize.practice),
              ),
            ),
        ]);
      },
    );
  }
}
