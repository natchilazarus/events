export const AAD_PREFIX = 'natchi-events:v1:';
const encoder = new TextEncoder();

export function fromBase64(value) {
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}

export function toBase64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 8192) result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(result);
}

export async function deriveKey(password, config) {
  if (config.format !== 1 || config.kdf !== 'PBKDF2-SHA256' || config.iterations !== 600000 || fromBase64(config.salt).length !== 16) throw new Error('Unsupported encryption configuration');
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2', salt:fromBase64(config.salt), iterations:config.iterations, hash:'SHA-256'}, material, {name:'AES-GCM', length:256}, true, ['encrypt','decrypt']);
}

export async function seal(key, bytes, context) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:encoder.encode(AAD_PREFIX + context)}, key, bytes));
  const result = new Uint8Array(13 + ciphertext.length);
  result[0] = 1;
  result.set(iv, 1);
  result.set(ciphertext, 13);
  return result;
}

export async function open(key, bytes, context) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (data.length < 29 || data[0] !== 1) throw new Error('Invalid encrypted file');
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM', iv:data.subarray(1,13), additionalData:encoder.encode(AAD_PREFIX + context)}, key, data.subarray(13)));
}
