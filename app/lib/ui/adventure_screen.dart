import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';
import '../core/engine.dart';
import 'quiz_screen.dart';
import 'widgets.dart';

const int kChaptersPerModule = 5;

/// Adventure map: one trail per module, five chapters each, unlocked in order.
class AdventureScreen extends StatelessWidget {
  final AppState app;
  const AdventureScreen({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        return ListView(padding: const EdgeInsets.all(16), physics: const AlwaysScrollableScrollPhysics(), children: [
          SyncBanner(app: app),
          Text('Adventure Map', style: Theme.of(context).textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
          const Text('Finish a chapter with 60% correct to earn +30 SP (once per chapter). Chapters get harder as you go.'),
          for (final m in kModules) _trail(context, m),
        ]);
      },
    );
  }

  Widget _trail(BuildContext context, ModuleDef m) {
    final cs = Theme.of(context).colorScheme;
    var unlocked = true;
    final nodes = <Widget>[];
    for (var n = 1; n <= kChaptersPerModule; n++) {
      final id = '${m.id}-ch$n';
      final done = app.chapterDone(id);
      final open = unlocked;
      final difficulty = (((n - 1) ~/ 2) + 1).clamp(1, 3);
      nodes.add(Expanded(
        child: GestureDetector(
          onTap: open ? () => launchQuiz(context, app, module: m.id, kind: 'chapter', count: QuizSize.chapter, chapterId: id, difficulty: difficulty) : null,
          child: Column(children: [
            CircleAvatar(
              radius: 22,
              backgroundColor: done ? Color(m.colorValue) : (open ? cs.primaryContainer : cs.surfaceContainerHigh),
              child: done ? const Icon(Icons.check, color: Colors.white) : (open ? Text('$n', style: const TextStyle(fontWeight: FontWeight.w800)) : const Icon(Icons.lock, size: 18)),
            ),
            const SizedBox(height: 2),
            Text('Ch $n', style: Theme.of(context).textTheme.labelSmall),
          ]),
        ),
      ));
      unlocked = done;
    }
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${m.emoji} ${m.title}', style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800)),
          Text(m.subtitle, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 10),
          Row(children: nodes),
        ]),
      ),
    );
  }
}
