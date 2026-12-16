import 'package:flutter/material.dart';

import '../core/app_state.dart';
import '../core/config.dart';

class Section extends StatelessWidget {
  final String title;
  final Widget? trailing;
  const Section(this.title, {super.key, this.trailing});
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 14, bottom: 4),
        child: Row(children: [
          Expanded(child: Text(title, style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700))),
          if (trailing != null) trailing!,
        ]),
      );
}

class StatTile extends StatelessWidget {
  final String label;
  final String value;
  final String? emoji;
  final String? note;
  const StatTile({super.key, required this.label, required this.value, this.emoji, this.note});
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${emoji ?? ''} $label'.trim(), style: t.labelMedium),
          const SizedBox(height: 4),
          Text(value, style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
          if (note != null) Text(note!, style: t.bodySmall),
        ]),
      ),
    );
  }
}

class SyncBanner extends StatelessWidget {
  final AppState app;
  const SyncBanner({super.key, required this.app});
  @override
  Widget build(BuildContext context) {
    final String? text = app.syncing
        ? 'Syncing…'
        : app.syncMessage ?? (app.pendingCount > 0 ? '${app.pendingCount} quiz(es) waiting to be verified' : null);
    if (text == null) return const SizedBox.shrink();
    final c = Theme.of(context).colorScheme;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(color: c.secondaryContainer, borderRadius: BorderRadius.circular(12)),
      child: Row(children: [
        Icon(app.syncing ? Icons.sync : Icons.cloud_off, size: 18, color: c.onSecondaryContainer),
        const SizedBox(width: 8),
        Expanded(child: Text(text, style: TextStyle(color: c.onSecondaryContainer))),
        if (!app.syncing) TextButton(onPressed: app.syncNow, child: const Text('Retry')),
      ]),
    );
  }
}

class LevelBar extends StatelessWidget {
  final int xp;
  const LevelBar({super.key, required this.xp});
  @override
  Widget build(BuildContext context) {
    final cur = levelFor(xp);
    final next = nextLevel(xp);
    final progress = next == null ? 1.0 : ((xp - cur.minXp) / (next.minXp - cur.minXp)).clamp(0.0, 1.0);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: LinearProgressIndicator(value: progress, minHeight: 10),
      ),
      const SizedBox(height: 4),
      Text(next == null ? 'Max level reached' : '$xp / ${next.minXp} XP to ${next.name}', style: Theme.of(context).textTheme.bodySmall),
    ]);
  }
}

/// Little coin that pops up and floats away: the only animation in the app.
class CoinBurst extends StatelessWidget {
  final String text;
  const CoinBurst({super.key, required this.text});
  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 900),
      curve: Curves.elasticOut,
      builder: (context, v, _) => Transform.scale(
        scale: v.clamp(0.0, 1.2),
        child: Column(children: [
          const Text('🪙', style: TextStyle(fontSize: 56)),
          Text(text, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
        ]),
      ),
    );
  }
}
