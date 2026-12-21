import "server-only";
// 직원 PIN 해시(JT-807). PIN 원문은 저장하지도 로그에 남기지도 않는다. 해시만 venue_secrets.staff_pin_hash에 둔다.
// 형식: scrypt$<N>$<r>$<p>$<salt 16바이트 base64url>$<키 32바이트 base64url> (DB admin_set_staff_pin이 형식을 다시 본다)
// 6자리 PIN은 경우의 수가 적어 해시만으로는 지킬 수 없다. 검증 경로(JT-407)는 반드시 시도 횟수를 제한한다.
import { randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;

function scrypt(pin: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(pin, salt, KEY_LENGTH, options, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

export async function hashStaffPin(pin: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await scrypt(pin, salt, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

const HASH = /^scrypt\$(\d{1,8})\$(\d{1,3})\$(\d{1,3})\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{43})$/;

/** 저장된 해시와 PIN을 비교한다(상수 시간). 형식이 틀린 해시는 false */
export async function verifyStaffPin(pin: string, stored: string): Promise<boolean> {
  const match = HASH.exec(stored);
  if (!match) return false;
  const [, n, r, p, salt, key] = match;
  const expected = Buffer.from(key, "base64url");
  const actual = await scrypt(pin, Buffer.from(salt, "base64url"), { N: Number(n), r: Number(r), p: Number(p) });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
