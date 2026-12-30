// Encrypts and sends one web push message (RFC 8291 and RFC 8292), using only what Node includes.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto';

const un64 = (s) => Buffer.from(s, 'base64url');
const hkdf = (secret, salt, info, length) => Buffer.from(hkdfSync('sha256', secret, salt, info, length));

export function encrypt(text, { p256dh, auth }, { salt = randomBytes(16), privateKey } = {}) {
  const ecdh = createECDH('prime256v1');
  if (privateKey) ecdh.setPrivateKey(privateKey); else ecdh.generateKeys();
  const theirs = un64(p256dh), ours = ecdh.getPublicKey();
  const secret = hkdf(ecdh.computeSecret(theirs), un64(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, ours]), 32);
  const key = hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16), nonce = hkdf(secret, salt, 'Content-Encoding: nonce\0', 12);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const body = Buffer.concat([cipher.update(text), cipher.update(Buffer.from([2])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([ours.length]), ours, body]);
}

export function vapidHeader(endpoint, { publicKey, privateKey }, subject, now = Date.now()) {
  const point = un64(publicKey), part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url'), d: privateKey } });
  const claims = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  return `vapid t=${claims}.${sign('sha256', Buffer.from(claims), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}, k=${publicKey}`;
}

export function send(device, message, vapid, subject) {
  return fetch(device.endpoint, {
    method: 'POST',
    headers: { TTL: '43200', Urgency: 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Authorization: vapidHeader(device.endpoint, vapid, subject) },
    body: encrypt(JSON.stringify(message), device.keys),
  });
}
