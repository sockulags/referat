/** Monotonic time on the recording, independent of UI frames and live text.
 * A mark during a pause stays at the same point until capture resumes. */
export class RecordingClock {
  private recorded = 0
  private since: number | undefined
  constructor(private readonly now: () => number = () => performance.now()) {}

  get milliseconds(): number {
    return this.recorded + (this.since === undefined ? 0 : this.now() - this.since)
  }

  resume(): void {
    this.since ??= this.now()
  }

  pause(): void {
    this.recorded = this.milliseconds
    this.since = undefined
  }
}
