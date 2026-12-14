// Håller reda på när det är dags att påminna om att spara en säkerhetskopia.

const DAY = 24 * 60 * 60 * 1000;
const DAYS_UNTIL_REMINDER = 14, DAYS_TO_SNOOZE = 7;

export class BackupReminder {
  /** key är nyckeln i localStorage. Den är skild från trädets, så att trädets format inte ändras. */
  constructor(key = 'slakttradet-kopia') {
    this.key = key;
    this.isKnown = false;   // sant om det finns något sparat sedan tidigare
    this.remindAt = null;   // tiden för påminnelsen, eller null om inget har ändrats sedan senaste kopian
    try {
      const data = JSON.parse(localStorage.getItem(this.key) || 'null');
      if (data) {
        this.isKnown = true;
        this.remindAt = data.remindAt;
      }
    } catch { /* går inte att läsa, börja om */ }
  }

  get isDue() {
    return this.remindAt !== null && Date.now() >= this.remindAt;
  }

  /** Trädet har ändrats. Den första ändringen efter en kopia startar nedräkningen. */
  treeChanged() {
    if (this.remindAt === null) this.set(Date.now() + DAYS_UNTIL_REMINDER * DAY);
  }
  /** En säkerhetskopia har sparats. */
  backupSaved() {
    this.set(null);
  }
  snooze() {
    this.set(Date.now() + DAYS_TO_SNOOZE * DAY);
  }

  set(remindAt) {
    this.isKnown = true;
    this.remindAt = remindAt;
    try {
      localStorage.setItem(this.key, JSON.stringify({ remindAt }));
    } catch { /* lagringen är full eller avstängd, det varnar Storage för */ }
  }
}
