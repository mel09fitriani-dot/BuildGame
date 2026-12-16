import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';
import '../core/engine.dart';
import 'quiz_screen.dart';
import 'widgets.dart';

class HomeScreen extends StatelessWidget {
  final AppState app;
  final void Function(int) goTab;
  const HomeScreen({super.key, required this.app, required this.goTab});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        final t = Theme.of(context).textTheme;
        final xp = app.verifiedXp;
        final mission = app.missionModule;
        final days = app.last7Days;
        const dayNames = ['6d', '5d', '4d', '3d', '2d', 'Yest', 'Today'];
        return ListView(padding: const EdgeInsets.all(16), physics: const AlwaysScrollableScrollPhysics(), children: [
          SyncBanner(app: app),
          Row(children: [
            CircleAvatar(radius: 30, child: Text(app.avatar, style: const TextStyle(fontSize: 30))),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text('Hi, ${app.displayName}!', style: t.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
                Text('${levelFor(xp).name} • ${gradeTitle(app.grade)}', style: t.bodySmall),
              ]),
            ),
          ]),
          const SizedBox(height: 12),
          LevelBar(xp: xp),
          Row(children: [
            Expanded(child: StatTile(label: 'Smart Points', emoji: '🪙', value: '${app.verifiedSp}', note: app.pendingSp > 0 ? '+${app.pendingSp} pending' : 'verified')),
            Expanded(child: StatTile(label: 'XP', emoji: '⭐', value: '$xp', note: app.pendingXp > 0 ? '+${app.pendingXp} pending' : 'verified')),
          ]),
          const Section('Today'),
          _challenge(
            context,
            emoji: '🎯',
            title: 'Daily Mission: ${mission.title}',
            subtitle: 'Answer 5 questions • +20 SP (need 60% correct)',
            done: app.missionDone,
            onStart: () => launchQuiz(context, app, module: mission.id, kind: 'mission', count: QuizSize.mission),
          ),
          _challenge(
            context,
            emoji: '☀️',
            title: 'Daily Quiz',
            subtitle: 'Mixed 5 questions • +10 SP',
            done: app.dailyDone,
            onStart: () => launchQuiz(context, app, module: null, kind: 'daily', count: QuizSize.daily),
          ),
          const Section('This week'),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  for (var i = 0; i < 7; i++)
                    Column(children: [
                      CircleAvatar(
                        radius: 14,
                        backgroundColor: days[i] ? Theme.of(context).colorScheme.primary : Theme.of(context).colorScheme.surfaceContainerHigh,
                        child: Icon(days[i] ? Icons.check : Icons.remove, size: 16, color: days[i] ? Theme.of(context).colorScheme.onPrimary : null),
                      ),
                      Text(dayNames[i], style: t.labelSmall),
                    ]),
                ]),
                const SizedBox(height: 8),
                Text('${app.sessionsThisWeek} quizzes this week • study 5 days in a row for +50 SP', style: t.bodySmall),
              ]),
            ),
          ),
          _challenge(
            context,
            emoji: '🏆',
            title: 'Weekly Challenge',
            subtitle: '15 mixed questions • +100 SP (need 70% correct)',
            done: app.weeklyDone,
            onStart: () => launchQuiz(context, app, module: null, kind: 'weekly', count: QuizSize.weekly),
          ),
          const Section('Badges'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final e in kBadgeInfo.entries)
              Chip(
                avatar: Text(app.badgeIds.contains(e.key) ? '🏅' : '🔒'),
                label: Text(e.value),
                backgroundColor: app.badgeIds.contains(e.key) ? Theme.of(context).colorScheme.primaryContainer : null,
              ),
          ]),
          const Section('Rewards'),
          Card(
            child: ListTile(
              leading: const Text('🎁', style: TextStyle(fontSize: 28)),
              title: const Text('Redeem rewards'),
              subtitle: Text('${app.verifiedSp} verified SP available'),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => goTab(3),
            ),
          ),
        ]);
      },
    );
  }

  Widget _challenge(BuildContext context, {required String emoji, required String title, required String subtitle, required bool done, required VoidCallback onStart}) {
    return Card(
      child: ListTile(
        leading: Text(emoji, style: const TextStyle(fontSize: 28)),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text(done ? 'Completed ✔ (replays earn no bonus)' : subtitle),
        trailing: FilledButton(onPressed: onStart, child: Text(done ? 'Again' : 'Start')),
      ),
    );
  }
}
