import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {deriveKey,seal,open} from '../site/crypto.mjs';

const config={format:1,kdf:'PBKDF2-SHA256',iterations:600000,salt:randomBytes(16).toString('base64')};
const key=await deriveKey('test-only-passphrase',config);
const original=new TextEncoder().encode('%PDF-1.7 confidential slide data');

test('content decrypts byte-for-byte with the correct password',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  assert.deepEqual(await open(key,ciphertext,'page:example'),original);
  assert.equal(Buffer.from(ciphertext).includes(Buffer.from(original)),false);
});
test('an incorrect password cannot decrypt a page',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  const wrong=await deriveKey('wrong-passphrase',config);
  await assert.rejects(open(wrong,ciphertext,'page:example'));
});
test('changed ciphertext and substituted pages are rejected',async()=>{
  const ciphertext=await seal(key,original,'page:example');
  await assert.rejects(open(key,ciphertext,'manifest'));
  ciphertext[ciphertext.length-1]^=1;
  await assert.rejects(open(key,ciphertext,'page:example'));
});
test('re-encrypting the same page uses a fresh nonce',async()=>{
  const first=await seal(key,original,'page:example');
  const second=await seal(key,original,'page:example');
  assert.notDeepEqual(first,second);
});
test('malformed files and downgraded key derivation are rejected',async()=>{
  await assert.rejects(open(key,new Uint8Array(5),'manifest'));
  await assert.rejects(deriveKey('test-only-passphrase',{...config,iterations:1}));
});
