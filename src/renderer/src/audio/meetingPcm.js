/* global AudioWorkletProcessor, registerProcessor */
// The recording context runs at 48 kHz. Web Audio mixes the two sources
// into a mono input. Average every three samples, keeping phase across blocks.
class MeetingPcm extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Int16Array(4000)
    this.used = this.count = this.sum = 0
    this.active = false
    this.port.onmessage = ({ data }) => {
      if (data === 'boundary') {
        this.port.postMessage(this.used)
        return
      }
      this.active = data === 'resume'
      if (data === 'stop') {
        if (this.used) this.port.postMessage(this.block.slice(0, this.used).buffer)
        this.port.postMessage(null)
      }
    }
  }

  // AudioWorklet modules run as plain JS, outside the renderer bundle.
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  process(inputs) {
    const samples = inputs[0][0]
    if (this.active && samples) {
      for (const sample of samples) {
        this.sum += sample
        if (++this.count === 3) {
          this.block[this.used++] = Math.max(
            -32768,
            Math.min(32767, Math.round((this.sum * 32768) / 3))
          )
          this.sum = this.count = 0
          if (this.used === this.block.length) {
            this.port.postMessage(this.block.buffer)
            this.used = 0
          }
        }
      }
    }
    return true
  }
}
registerProcessor('meeting-pcm', MeetingPcm)
