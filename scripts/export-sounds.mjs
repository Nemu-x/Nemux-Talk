// Writes every sound of Nemux Talk as a WAV file, for people who want to listen to them.
//   node scripts/export-sounds.mjs [build/sounds]
import { mkdirSync, writeFileSync } from 'node:fs'
import { PROFILES, render, SAMPLE_RATE, SOUNDS } from '../apps/web/src/lib/synth.ts'

const folder = process.argv[2] ?? 'build/sounds'
for (const profile of PROFILES.filter((name) => name !== 'silent')) {
  mkdirSync(`${folder}/${profile}`, { recursive: true })
  for (const name of SOUNDS) {
    const samples = render(profile, name)
    const file = Buffer.alloc(44 + samples.length * 2)
    file.write('RIFF', 0)
    file.writeUInt32LE(file.length - 8, 4)
    file.write('WAVEfmt ', 8)
    file.writeUInt32LE(16, 16)
    file.writeUInt16LE(1, 20)
    file.writeUInt16LE(1, 22)
    file.writeUInt32LE(SAMPLE_RATE, 24)
    file.writeUInt32LE(SAMPLE_RATE * 2, 28)
    file.writeUInt16LE(2, 32)
    file.writeUInt16LE(16, 34)
    file.write('data', 36)
    file.writeUInt32LE(samples.length * 2, 40)
    samples.forEach((value, index) =>
      file.writeInt16LE(Math.round(Math.max(-1, Math.min(1, value)) * 32767), 44 + index * 2),
    )
    writeFileSync(`${folder}/${profile}/${name}.wav`, file)
  }
}
console.log(`${SOUNDS.length} sounds of ${PROFILES.length - 1} profiles in ${folder}`)
