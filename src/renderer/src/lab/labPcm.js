/* global AudioWorkletProcessor, registerProcessor */
// 48 kHz mono input. Average three adjacent samples, retaining the partial
// triplet across render quanta. Deliver 40 ms per message at 16 kHz.
class LabPcm extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(640)
    this.used = this.count = this.sum = 0
    this.active = false
    this.port.onmessage = ({ data }) => {
      this.active = data === 'resume'
      if (data === 'stop') {
        if (this.used) this.port.postMessage(this.block.slice(0, this.used).buffer)
        this.port.postMessage(null)
      }
    }
  }

  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  process(inputs) {
    if (this.active && inputs[0][0]) {
      for (const sample of inputs[0][0]) {
        this.sum += sample
        if (++this.count === 3) {
          this.block[this.used++] = this.sum / 3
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
registerProcessor('lab-pcm', LabPcm)
