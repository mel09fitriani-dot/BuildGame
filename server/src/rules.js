// Single source of truth for game rules on the server. The Flutter app mirrors
// these numbers for *display only*; the server is authoritative.

export const MODULES = ['brain', 'english', 'science', 'history', 'money', 'mystery'];
export const GRADES = ['SMP9', 'SMA11'];
export const KINDS = ['practice', 'daily', 'chapter', 'mission', 'weekly'];

// Smart Points (redeemable) awarded for verified activity.
export const SP = {
  dailyQuiz: 10,
  correctAnswer: 2,
  chapter: 30,
  dailyMission: 20,
  weeklyChallenge: 100,
  streak5: 50,
};

// Experience points (never redeemable). Per-question XP comes from question.points.
export const XP_BONUS = {
  dailyQuiz: 20,
  chapter: 50,
  dailyMission: 40,
  weeklyChallenge: 200,
  streak5: 100,
};

export const LEVELS = [
  { name: 'Beginner', minXp: 0 },
  { name: 'Explorer', minXp: 500 },
  { name: 'Smart Learner', minXp: 1500 },
  { name: 'Genius', minXp: 3000 },
  { name: 'Mastermind', minXp: 6000 },
  { name: 'Legend', minXp: 10000 },
];

export function levelForXp(xp) {
  let cur = LEVELS[0];
  for (const l of LEVELS) if (xp >= l.minXp) cur = l;
  const next = LEVELS.find((l) => xp < l.minXp) || null;
  return { name: cur.name, minXp: cur.minXp, next: next ? { name: next.name, minXp: next.minXp } : null };
}

// Admin-editable settings (stored in the `config` table). Values are JSON.
export const DEFAULT_CONFIG = {
  rupiah_per_1000_sp: 10000,
  redemption_tiers_sp: [1000, 2500, 5000, 10000],
  monthly_budget_rupiah: 500000,
  student_monthly_limit_rupiah: 100000,
  daily_correct_sp_cap: 60,
  repeat_window_days: 7,
  min_seconds_per_question: 2,
  min_questions_daily: 5,
  min_questions_chapter: 4,
  min_accuracy_chapter: 0.6,
  min_questions_mission: 5,
  min_accuracy_mission: 0.6,
  min_questions_weekly: 15,
  min_accuracy_weekly: 0.7,
  max_sessions_per_hour: 40,
  questions_version: 1,
};

// Validation for values the admin may change.
export const CONFIG_VALIDATORS = {
  rupiah_per_1000_sp: (v) => Number.isInteger(v) && v >= 0 && v <= 1_000_000,
  redemption_tiers_sp: (v) =>
    Array.isArray(v) && v.length > 0 && v.length <= 10 && v.every((n) => Number.isInteger(n) && n > 0 && n % 1000 === 0),
  monthly_budget_rupiah: (v) => Number.isInteger(v) && v >= 0,
  student_monthly_limit_rupiah: (v) => Number.isInteger(v) && v >= 0,
  daily_correct_sp_cap: (v) => Number.isInteger(v) && v >= 0 && v <= 1000,
  repeat_window_days: (v) => Number.isInteger(v) && v >= 0 && v <= 90,
  min_seconds_per_question: (v) => Number.isFinite(v) && v >= 0 && v <= 60,
  min_questions_daily: (v) => Number.isInteger(v) && v >= 1 && v <= 50,
  min_questions_chapter: (v) => Number.isInteger(v) && v >= 1 && v <= 50,
  min_accuracy_chapter: (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  min_questions_mission: (v) => Number.isInteger(v) && v >= 1 && v <= 50,
  min_accuracy_mission: (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  min_questions_weekly: (v) => Number.isInteger(v) && v >= 1 && v <= 100,
  min_accuracy_weekly: (v) => Number.isFinite(v) && v >= 0 && v <= 1,
  max_sessions_per_hour: (v) => Number.isInteger(v) && v >= 1 && v <= 1000,
};

// Badge thresholds are non-monetary, so they are intentionally simple.
export const BADGES = [
  { id: 'math_genius', name: 'Math Genius', module: 'brain', minCorrect: 40, minAccuracy: 0.8 },
  { id: 'english_champion', name: 'English Champion', module: 'english', minCorrect: 40, minAccuracy: 0.8 },
  { id: 'science_master', name: 'Science Master', module: 'science', minCorrect: 40, minAccuracy: 0.8 },
  { id: 'reading_hero', name: 'Reading Hero', module: 'english', subject: 'Reading', minCorrect: 20, minAccuracy: 0.75 },
  { id: 'mystery_solver', name: 'Mystery Solver', module: 'mystery', minCorrect: 30, minAccuracy: 0.7 },
  { id: 'financial_expert', name: 'Financial Expert', module: 'money', minCorrect: 30, minAccuracy: 0.8 },
  { id: 'consistent_learner', name: 'Consistent Learner', streak5: true },
];
