// PIN de acceso: se guarda solo un hash con sal (PBKDF2), nunca el PIN.
const enc = new TextEncoder()

const hex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16))

export interface PinRecord {
  salt: string
  hash: string
}

async function derive(pin: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits'])
  return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: salt as BufferSource, iterations: 150_000, hash: 'SHA-256' }, base, 256)
}

export async function hashPin(pin: string): Promise<PinRecord> {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { salt: hex(salt), hash: hex(await derive(pin, salt)) }
}

export async function checkPin(pin: string, rec: PinRecord): Promise<boolean> {
  return hex(await derive(pin, unhex(rec.salt))) === rec.hash
}
