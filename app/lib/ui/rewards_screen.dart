import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/app_state.dart';
import '../core/config.dart';
import 'widgets.dart';

class RewardsScreen extends StatefulWidget {
  final AppState app;
  const RewardsScreen({super.key, required this.app});
  @override
  State<RewardsScreen> createState() => _RewardsScreenState();
}

class _RewardsScreenState extends State<RewardsScreen> {
  bool _busy = false;

  Future<void> _redeem(int sp, int rp) async {
    final messenger = ScaffoldMessenger.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: Text('Request ${rupiah(rp)}?'),
        content: Text(
            '$sp Smart Points will be reserved for this request. An administrator must approve it and pay you in person or by agreed transfer. '
            'The points are only deducted after the payment is confirmed. Please make sure your guardian knows about this request.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Send request')),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await widget.app.requestRedemption(sp);
      messenger.showSnackBar(const SnackBar(content: Text('Request sent. Waiting for administrator approval.')));
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.isNetwork ? 'You need to be online to request a reward.' : e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.app;
    return ListenableBuilder(
      listenable: app,
      builder: (context, _) {
        final info = app.rewardInfo;
        final t = Theme.of(context).textTheme;
        final consent = info?['guardianConsent'] == true;
        final available = (info?['spAvailable'] as num?)?.toInt() ?? 0;
        final tiers = ((info?['tiers'] as List?) ?? const []).cast<Map>();
        final limit = (info?['studentMonthlyLimitRupiah'] as num?)?.toInt() ?? 0;
        final used = (info?['studentMonthlyUsedRupiah'] as num?)?.toInt() ?? 0;
        return ListView(padding: const EdgeInsets.all(16), physics: const AlwaysScrollableScrollPhysics(), children: [
          SyncBanner(app: app),
          Text('Rewards', style: t.headlineSmall?.copyWith(fontWeight: FontWeight.w800)),
          Row(children: [
            Expanded(child: StatTile(label: 'Redeemable SP', emoji: '🪙', value: '$available', note: 'verified by server')),
            Expanded(child: StatTile(label: 'Pending SP', emoji: '⏳', value: '${app.pendingSp}', note: 'not redeemable yet')),
          ]),
          if (info == null)
            const Card(child: Padding(padding: EdgeInsets.all(14), child: Text('Reward information will appear after your first online sync.')))
          else ...[
            if (!consent)
              Card(
                color: Theme.of(context).colorScheme.errorContainer,
                child: const Padding(
                  padding: EdgeInsets.all(14),
                  child: Text('Real-money rewards need your guardian to be informed. Ask your administrator to record your guardian’s consent, then you can redeem.'),
                ),
              ),
            Section('Choose a reward', trailing: Text('${rupiah(info['rupiahPer1000Sp'] as num)} per 1,000 SP', style: t.bodySmall)),
            for (final tier in tiers)
              Card(
                child: ListTile(
                  leading: const Text('🎁', style: TextStyle(fontSize: 26)),
                  title: Text(rupiah(tier['rupiah'] as num), style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text('${tier['sp']} SP'),
                  trailing: FilledButton(
                    onPressed: (_busy || !consent || available < (tier['sp'] as num)) ? null : () => _redeem((tier['sp'] as num).toInt(), (tier['rupiah'] as num).toInt()),
                    child: const Text('Redeem'),
                  ),
                ),
              ),
            Text('This month: ${rupiah(used)} of your ${rupiah(limit)} limit used. Rewards cannot be transferred to anyone else.', style: t.bodySmall),
          ],
          const Section('My requests'),
          if (app.myRedemptions.isEmpty) const Text('No requests yet.'),
          for (final r in app.myRedemptions.cast<Map>())
            Card(
              child: ListTile(
                title: Text('${rupiah(r['rupiah'] as num)} • ${r['sp_amount']} SP'),
                subtitle: Text(_statusText(r)),
                trailing: Chip(label: Text(r['status'] as String)),
              ),
            ),
          const Section('Point history'),
          if (app.transactions.isEmpty) const Text('Your verified point history will appear here.'),
          for (final tx in app.transactions.cast<Map>().take(30))
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Text((tx['kind'] == 'SP') ? '🪙' : '⭐'),
              title: Text(_reasonText(tx['reason'] as String)),
              trailing: Text('${(tx['amount'] as num) > 0 ? '+' : ''}${tx['amount']} ${tx['kind']}', style: const TextStyle(fontWeight: FontWeight.w700)),
            ),
        ]);
      },
    );
  }

  static String _statusText(Map r) {
    switch (r['status']) {
      case 'pending':
        return 'Waiting for the administrator';
      case 'approved':
        return 'Approved — waiting for payment confirmation';
      case 'paid':
        return 'Paid ✔';
      case 'rejected':
        return 'Rejected: ${r['reject_reason'] ?? ''}';
      default:
        return '';
    }
  }

  static String _reasonText(String r) {
    if (r.startsWith('admin_adjustment')) return 'Adjustment by administrator';
    switch (r) {
      case 'correct_answers':
        return 'Correct answers';
      case 'daily_quiz':
        return 'Daily quiz';
      case 'chapter_complete':
        return 'Chapter completed';
      case 'daily_mission':
        return 'Daily mission';
      case 'weekly_challenge':
        return 'Weekly challenge';
      case 'streak_5':
        return '5-day streak';
      case 'redemption_paid':
        return 'Reward paid out';
      default:
        return r;
    }
  }
}
