import type { RecordingHealth } from '../../types/recording-health.js';
import { presentRecordingHealth } from '../lib/action-presentation.js';

const KEY = 'recordingHealth';
class RecordingHealthService {
  private state: RecordingHealth = { phase: 'unknown' };
  private epoch = 0;
  private started = false;
  private pending?: RecordingHealth;
  private writing = false;
  private notificationPending = false;
  private notifying = false;

  public get(): RecordingHealth { return { ...this.state }; }

  public refreshPresentation(): void { this.present(); }

  // Restore is deliberately independent of background readiness and the recording queue.
  public start(): void {
    if (this.started) return;
    this.started = true;
    const epoch = this.epoch;
    const timer = setTimeout(() => {
      if (epoch === this.epoch) this.present();
    }, 1000);
    void Promise.resolve().then(() => chrome.storage.local.get(KEY)).then(result => {
      if (epoch !== this.epoch) return;
      const saved = result[KEY];
      if (saved && ['healthy', 'error', 'recovered', 'unknown'].includes(saved.phase)) {
        this.state = { phase: saved.phase };
        for (const key of ['failedAt', 'recoveredAt'] as const) {
          if (Number.isFinite(saved[key]) && saved[key] >= 0) this.state[key] = saved[key];
        }
      } else this.state = { phase: saved === undefined ? 'healthy' : 'unknown' };
      this.present();
    }).catch(() => { if (epoch === this.epoch) this.present(); }).finally(() => clearTimeout(timer));
  }

  public failed(): void {
    ++this.epoch;
    if (this.state.phase === 'error') return;
    this.transition({ phase: 'error', failedAt: Date.now() });
  }

  public committed(): void {
    // Even an unchanged success invalidates an older asynchronous restore.
    ++this.epoch;
    if (this.state.phase === 'healthy' || this.state.phase === 'recovered') return;
    this.transition({ phase: 'recovered', failedAt: this.state.failedAt, recoveredAt: Date.now() });
  }

  private transition(state: RecordingHealth): void {
    this.state = state;
    this.pending = this.get();
    this.drain();
    this.present();
  }

  // At most one in-flight storage operation plus one latest snapshot, even if APIs hang.
  private drain(): void {
    if (this.writing || !this.pending) return;
    const state = this.pending;
    this.pending = undefined;
    this.writing = true;
    void Promise.resolve().then(() => chrome.storage.local.set({ [KEY]: state })).catch(() => {}).finally(() => {
      this.writing = false;
      this.drain();
    });
  }

  private present(): void {
    presentRecordingHealth(this.state.phase);
    this.notificationPending = true;
    this.drainNotification();
  }

  private drainNotification(): void {
    if (this.notifying || !this.notificationPending) return;
    this.notificationPending = false;
    this.notifying = true;
    void Promise.resolve().then(() => chrome.runtime.sendMessage({ target: 'content', action: 'recordingHealthChanged' })).catch(() => {}).finally(() => {
      this.notifying = false;
      this.drainNotification();
    });
  }

}
export const recordingHealth = new RecordingHealthService();
