import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';
import 'widgets.dart';

class ProfileScreen extends StatelessWidget {
  final AppState app;
  const ProfileScreen({super.key, required this.app});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        final t = Theme.of(context).textTheme;
        final h = app.history.where((e) => e['status'] != 'rejected').toList();
        final totalQ = h.fold<int>(0, (a, e) => a + (e['total'] as int));
        final totalC = h.fold<int>(0, (a, e) => a + (e['correct'] as int));
        final seconds = h.fold<int>(0, (a, e) => a + ((e['duration_sec'] as int).clamp(0, 3600)));
        // Per-module accuracy from everything stored on this phone.
        final byModule = <String, List<int>>{};
        for (final e in h) {
          final m = e['module'] as String;
          if (m == 'mixed') continue;
          final v = byModule.putIfAbsent(m, () => [0, 0]);
          v[0] += e['correct'] as int;
          v[1] += e['total'] as int;
        }
        return ListView(padding: const EdgeInsets.all(16), physics: const AlwaysScrollableScrollPhysics(), children: [
          SyncBanner(app: app),
          Center(child: CircleAvatar(radius: 44, child: Text(app.avatar, style: const TextStyle(fontSize: 46)))),
          const SizedBox(height: 8),
          Center(child: Text(app.displayName, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800))),
          Center(child: Text('${levelFor(app.verifiedXp).name} • ${gradeTitle(app.grade)}')),
          const SizedBox(height: 10),
          Wrap(alignment: WrapAlignment.center, spacing: 6, children: [
            for (final a in kAvatars) ChoiceChip(label: Text(a, style: const TextStyle(fontSize: 20)), selected: app.avatar == a, onSelected: (_) => app.setAvatar(a)),
          ]),
          const Section('Progress on this phone'),
          Row(children: [
            Expanded(child: StatTile(label: 'Quizzes', value: '${h.length}')),
            Expanded(child: StatTile(label: 'Accuracy', value: totalQ == 0 ? '-' : '${(totalC * 100 / totalQ).round()}%')),
            Expanded(child: StatTile(label: 'Study time', value: '${(seconds / 60).round()}m')),
          ]),
          for (final m in kModules)
            if (byModule[m.id] != null && byModule[m.id]![1] > 0)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Text(m.emoji, style: const TextStyle(fontSize: 22)),
                title: Text(m.title),
                subtitle: LinearProgressIndicator(value: byModule[m.id]![0] / byModule[m.id]![1]),
                trailing: Text('${(byModule[m.id]![0] * 100 / byModule[m.id]![1]).round()}%'),
              ),
          const Section('Achievements'),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final e in kBadgeInfo.entries)
              Chip(avatar: Text(app.badgeIds.contains(e.key) ? '🏅' : '🔒'), label: Text(e.value)),
          ]),
          const Section('Sync'),
          Card(
            child: ListTile(
              leading: const Icon(Icons.sync),
              title: Text(app.pendingCount == 0 ? 'Everything is synced' : '${app.pendingCount} quiz(es) waiting to sync'),
              subtitle: Text(app.rejectedCount > 0 ? '${app.rejectedCount} quiz(es) were not accepted by the server.' : 'Points are verified by the server, never by this phone.'),
              trailing: TextButton(onPressed: app.syncing ? null : app.syncNow, child: const Text('Sync now')),
            ),
          ),
          const Section('Privacy'),
          const Text('SMART QUEST stores only your username, display name, grade and learning results. Your information is never shown to other players, and there are no ads or in-app purchases.'),
          const SizedBox(height: 16),
          OutlinedButton.icon(
            icon: const Icon(Icons.logout),
            label: const Text('Sign out'),
            onPressed: () async {
              final ok = await showDialog<bool>(
                context: context,
                builder: (c) => AlertDialog(
                  title: const Text('Sign out?'),
                  content: Text(app.pendingCount > 0
                      ? 'You still have ${app.pendingCount} quiz(es) that are not synced yet. They stay on this phone and sync after you sign in again.'
                      : 'You will need your password to sign in again.'),
                  actions: [
                    TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
                    TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Sign out')),
                  ],
                ),
              );
              if (ok == true) await app.logout();
            },
          ),
        ]);
      },
    );
  }
}
