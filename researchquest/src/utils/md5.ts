/**
 * MD5 of an ASCII string, in hex. Only for deriving record IDs the way the
 * database does (`md5(...)::uuid`), never for anything secret.
 */
export function md5(text: string): string {
  const length = text.length;
  const words = new Int32Array((((length + 8) >>> 6) + 1) * 16);
  for (let index = 0; index < length; index += 1) words[index >> 2]! |= text.charCodeAt(index) << ((index % 4) * 8);
  words[length >> 2]! |= 0x80 << ((length % 4) * 8);
  words[words.length - 2] = length * 8;

  const state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
  for (let block = 0; block < words.length; block += 16) {
    let [a, b, c, d] = state as [number, number, number, number];
    for (let step = 0; step < 64; step += 1) {
      const round = step >> 4;
      const mixed = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]!;
      const word = words[block + [step, 5 * step + 1, 3 * step + 5, 7 * step][round]! % 16]!;
      const sum = (a + mixed + word + Math.floor(Math.abs(Math.sin(step + 1)) * 2 ** 32)) | 0;
      const shift = SHIFTS[round]![step % 4]!;
      [a, d, c, b] = [d, c, b, (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0];
    }
    [a, b, c, d].forEach((value, index) => { state[index] = (state[index]! + value) | 0; });
  }
  return state.map((value) => [0, 8, 16, 24]
    .map((offset) => ((value >>> offset) & 255).toString(16).padStart(2, "0")).join("")).join("");
}

const SHIFTS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
