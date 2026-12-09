/* ---- js/storage.js ---- */
/**
 * ARROUT - Persistent storage (localStorage only, nothing leaves the device).
 * Holds cleared levels, stats, achievements and the weekly-tournament record.
 * Themes live in js/themes.js (key arrout_themes_v1), settings in js/settings.js (arrout_settings_v1),
 * daily-challenge progress in js/modes.js (arrout_daily_v1). RESET_KEYS lists everything "Reset" must clear.
 */

const STORAGE_KEY = 'arrow_escape_player_data_v1';
const BACKUP_KEY = 'arrout_progress_backup_v1';
const RESET_KEYS = [STORAGE_KEY, BACKUP_KEY, 'arrout_settings_v1', 'arrout_themes_v1', 'arrout_daily_v1', 'arrout_battle_v1', 'arrout_last_quote', 'arrout_tutorial_v1'];

const DEFAULT_ACHIEVEMENTS = [
  { id: 'first_escape', name: 'First Freedom', desc: 'Clear your first arrow puzzle.', unlocked: false },
  { id: 'novice_solver', name: 'Novice Solver', desc: 'Complete 5 different levels.', unlocked: false },
  { id: 'arrow_master', name: 'Arrow Maestro', desc: 'Complete 25 different levels.', unlocked: false },
  { id: 'speed_demon', name: 'Speed Demon', desc: 'Clear any puzzle in under 15 seconds.', unlocked: false },
  { id: 'pvp_first_win', name: 'First Blood', desc: 'Win your first Battle.', unlocked: false },
  { id: 'pvp_champion', name: 'Duelist Veteran', desc: 'Win 10 Battles.', unlocked: false },
  { id: 'tournament_qualifier', name: 'Contender', desc: 'Compete in the Weekly Tournament.', unlocked: false }
];

class StorageManager {
  constructor() {
    this.data = this.loadData();
    this.checkWeeklyReset();
  }

  loadData() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return this.mergeDefaults(JSON.parse(raw));
    } catch (e) {
      console.warn('Failed to load primary storage, checking backup:', e);
    }
    try {
      const bak = localStorage.getItem(BACKUP_KEY);
      if (bak) {
        const parsed = JSON.parse(bak);
        if (parsed && typeof parsed === 'object' && parsed.completedLevels) {
          console.info('[StorageManager] Restored player progress from backup key.');
          return this.mergeDefaults(parsed);
        }
      }
    } catch (e2) {
      console.warn('Failed to load backup storage, using defaults:', e2);
    }
    return this.getDefaultData();
  }

  getDefaultData() {
    const randomId = 'AE-' + Math.floor(100000 + Math.random() * 900000);
    return {
      playerId: randomId,
      username: 'Arrow Pilot',
      rating: 1200,
      stats: {
        levelsCompleted: 0,
        matchesPlayed: 0,
        matchesWon: 0,
        matchesLost: 0,
        fastestTime: 0
      },
      // levelId ("LVL-12") -> { clearedAt, difficulty, bestTime }
      completedLevels: {},
      // Weekly tournament: distinct level ids cleared this ISO week, points earned (1 per level)
      tournamentWeekId: this.getCurrentWeekId(),
      tournamentPoints: 0,
      tournamentWeeklyLevels: [],
      tournamentQualifyingLevels: [],
      tournamentScore: null,
      achievements: DEFAULT_ACHIEVEMENTS.map(a => ({ ...a })),
      settings: { sound: true, volume: 0.7, reducedMotion: false, vibration: true }
    };
  }

  mergeDefaults(saved) {
    const defaults = this.getDefaultData();
    const merged = { ...defaults, ...saved };
    merged.stats = { ...defaults.stats, ...(saved.stats || {}) };
    merged.settings = { ...defaults.settings, ...(saved.settings || {}) };
    delete merged.coins;
    if (typeof merged.tournamentPoints !== 'number') merged.tournamentPoints = 0;
    if (!Array.isArray(merged.tournamentWeeklyLevels)) merged.tournamentWeeklyLevels = [];
    if (!merged.completedLevels || typeof merged.completedLevels !== 'object') merged.completedLevels = {};
    merged.stats.levelsCompleted = Object.keys(merged.completedLevels).length;
    if (!Array.isArray(merged.tournamentQualifyingLevels)) merged.tournamentQualifyingLevels = [];
    // keep every default achievement; carry over the saved unlocked flag
    const savedAch = new Map((saved.achievements || []).map(a => [a.id, a]));
    merged.achievements = DEFAULT_ACHIEVEMENTS.map(def => {
      const m = savedAch.get(def.id);
      return m ? { ...def, unlocked: !!m.unlocked } : { ...def };
    });
    // Normalize default / legacy username to 'Arrow Pilot'
    if (!merged.username || merged.username === 'Player' || merged.username === 'ArrowPilot' || merged.username.startsWith('ArrowPilot_')) {
      merged.username = 'Arrow Pilot';
    }
    return merged;
  }

  saveLocalOnly() {
    if (this.data && this.data.completedLevels) {
      this.data.stats = this.data.stats || {};
      this.data.stats.levelsCompleted = Object.keys(this.data.completedLevels).length;
    }
    const serialized = JSON.stringify(this.data);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch (e) {
      console.error('Failed to save to localStorage:', e);
    }
    try {
      localStorage.setItem(BACKUP_KEY, JSON.stringify({
        playerId: this.data.playerId,
        username: this.data.username,
        rating: this.data.rating,
        stats: this.data.stats,
        completedLevels: this.data.completedLevels,
        tournamentWeekId: this.data.tournamentWeekId,
        tournamentPoints: this.data.tournamentPoints,
        tournamentWeeklyLevels: this.data.tournamentWeeklyLevels,
        tournamentQualifyingLevels: this.data.tournamentQualifyingLevels,
        tournamentScore: this.data.tournamentScore,
        achievements: this.data.achievements,
        settings: this.data.settings,
        updatedAt: Date.now()
      }));
    } catch (e) {}
  }

  save() {
    this.saveLocalOnly();
    if (window.FirebaseSync && typeof window.FirebaseSync.scheduleCloudSync === 'function') {
      window.FirebaseSync.scheduleCloudSync();
    }
  }

  // ISO week id, always computed in UTC so it matches the tournament countdown
  getCurrentWeekId() {
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const weekNo = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
  }

  checkWeeklyReset() {
    const cur = this.getCurrentWeekId();
    if (this.data.tournamentWeekId !== cur) {
      this.data.tournamentWeekId = cur;
      this.data.tournamentPoints = 0;
      this.data.tournamentWeeklyLevels = [];
      this.data.tournamentQualifyingLevels = [];
      this.data.tournamentScore = null;
      this.save();
    }
  }

  // Level clear
  recordLevelCompletion(levelId, difficulty = 'normal', completionTimeSec = 0) {
    this.checkWeeklyReset();
    const isFirstTime = !this.data.completedLevels[levelId];

    if (isFirstTime) {
      this.data.completedLevels[levelId] = { clearedAt: Date.now(), difficulty, bestTime: completionTimeSec };
      this.data.stats.levelsCompleted = Object.keys(this.data.completedLevels).length;
    } else {
      const rec = this.data.completedLevels[levelId];
      if (!rec.bestTime || completionTimeSec < rec.bestTime) rec.bestTime = completionTimeSec;
    }

    if (completionTimeSec > 0 && (!this.data.stats.fastestTime || completionTimeSec < this.data.stats.fastestTime)) {
      this.data.stats.fastestTime = completionTimeSec;
    }

    // Weekly tournament: 1 point earned for every level played/cleared in the campaign
    this.data.tournamentPoints = (this.data.tournamentPoints || 0) + 1;
    if (!this.data.tournamentWeeklyLevels) this.data.tournamentWeeklyLevels = [];
    if (!this.data.tournamentWeeklyLevels.includes(levelId)) {
      this.data.tournamentWeeklyLevels.push(levelId);
    }

    // Distinct levels tracking for achievement
    if (!this.data.tournamentQualifyingLevels.includes(levelId)) {
      this.data.tournamentQualifyingLevels.push(levelId);
    }
    this.unlockAchievement('tournament_qualifier');

    this.unlockAchievement('first_escape');
    if (this.data.stats.levelsCompleted >= 5) this.unlockAchievement('novice_solver');
    if (this.data.stats.levelsCompleted >= 25) this.unlockAchievement('arrow_master');
    if (completionTimeSec > 0 && completionTimeSec <= 15) this.unlockAchievement('speed_demon');

    this.save();

    // Auto-sync tournament score to Firebase live leaderboard
    if (window.tournamentManager && typeof window.tournamentManager.onLevelCompleted === 'function') {
      window.tournamentManager.onLevelCompleted(this.data.tournamentPoints);
    }

    return { isFirstTime, tournamentPoints: this.data.tournamentPoints };
  }

  // Battle result
  recordBattle(won, opponentRating = 1200) {
    const s = this.data.stats;
    s.matchesPlayed = (s.matchesPlayed || 0) + 1;
    const expected = 1 / (1 + Math.pow(10, (opponentRating - this.data.rating) / 400));
    const change = Math.round(32 * ((won ? 1 : 0) - expected));
    this.data.rating = Math.max(800, this.data.rating + change);
    if (won) {
      s.matchesWon = (s.matchesWon || 0) + 1;
      this.unlockAchievement('pvp_first_win');
      if (s.matchesWon >= 10) this.unlockAchievement('pvp_champion');
    } else {
      s.matchesLost = (s.matchesLost || 0) + 1;
    }
    this.save();
    return { ratingChange: change };
  }

  // Weekly tournament: keep the best (lowest) time of the week
  recordTournamentResult(timeSec) {
    this.checkWeeklyReset();
    const prev = this.data.tournamentScore;
    const best = prev && prev.timeSec <= timeSec ? prev.timeSec : timeSec;
    this.data.tournamentScore = { weekId: this.data.tournamentWeekId, timeSec: best, lastSec: timeSec, runs: ((prev && prev.runs) || 0) + 1 };
    this.unlockAchievement('tournament_qualifier');
    this.save();
    return this.data.tournamentScore;
  }

  unlockAchievement(achId) {
    const ach = this.data.achievements.find(a => a.id === achId);
    if (ach && !ach.unlocked) {
      ach.unlocked = true;
      this.save();
      if (window.soundEngine && window.soundEngine.playVictory) window.soundEngine.playVictory();
      if (window.showToast) window.showToast(`🏆 Achievement Unlocked: ${ach.name}!`);
      return true;
    }
    return false;
  }

  // Wipe every key the game uses
  static resetAll() {
    RESET_KEYS.forEach(k => { try { localStorage.removeItem(k); } catch (e) {} });
  }
}

window.StorageManager = StorageManager;
window.storageManager = new StorageManager();
