import { scryptAsync } from '@noble/hashes/scrypt.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import type { PasswordHasher } from '../../domain/auth/password-hasher'

const parameters = { N: 16384, r: 8, p: 5, dkLen: 32, maxmem: 32 * 1024 * 1024 }
export class ScryptPasswordHasher implements PasswordHasher {
  async hash(password: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16))
    const hash = await scryptAsync(password, salt, parameters)
    return `scrypt$16384$8$5$${bytesToHex(salt)}$${bytesToHex(hash)}`
  }
  async verify(password: string, encoded: string) {
    const match = /^scrypt\$16384\$8\$5\$([a-f0-9]{32})\$([a-f0-9]{64})$/.exec(
      encoded,
    )
    if (!match) return false
    const actual = await scryptAsync(password, hexToBytes(match[1]), parameters)
    const expected = hexToBytes(match[2])
    let mismatch = 0
    for (let i = 0; i < actual.length; i++) mismatch |= actual[i] ^ expected[i]
    return mismatch === 0
  }
}
