// 빌드 산출물(.next/static: 브라우저로 내려가는 파일)에 서버 전용 비밀값·모듈이 들어갔는지 검사한다.
// 사용: pnpm build && pnpm check:bundle   (값은 환경변수 또는 .env.local에서 읽는다)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const SECRET_NAMES = ["SUPABASE_SERVICE_ROLE_KEY"];
const STATIC_DIR = ".next/static";
// 서버 전용 모듈의 표식: 그 모듈이 동작하려면 반드시 들어가는 문자열이라 번들에 섞이면 함께 보인다.
// lib/qr: HMAC 서명 입력의 접두사(src/lib/qr/payload.ts QR_SIGNING_CONTEXT)
const SERVER_MODULE_MARKERS = [{ module: "src/lib/qr", marker: "jointable:venue-qr" }];

function readEnvLocal() {
  if (!existsSync(".env.local")) return {};
  const values = {};
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match) values[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return values;
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

if (!existsSync(STATIC_DIR)) {
  console.error(`${STATIC_DIR} not found. Run pnpm build first.`);
  process.exit(1);
}

const envLocal = readEnvLocal();
const secrets = SECRET_NAMES.map((name) => ({ name, value: process.env[name] || envLocal[name] }));
const missing = secrets.filter((s) => !s.value).map((s) => s.name);
if (missing.length > 0) {
  console.error(`Set ${missing.join(", ")} (env or .env.local) so the bundle can be checked.`);
  process.exit(1);
}

let files = 0;
const leaks = [];
for (const file of walk(STATIC_DIR)) {
  files += 1;
  const content = readFileSync(file, "utf8");
  for (const { name, value } of secrets) {
    // 값 자체와 변수 이름 둘 다 검사한다(이름이 보이면 클라이언트 코드가 읽으려 한 것).
    if (content.includes(value) || content.includes(name)) leaks.push(`${name} in ${file}`);
  }
  for (const { module, marker } of SERVER_MODULE_MARKERS) {
    if (content.includes(marker)) leaks.push(`${module} in ${file}`);
  }
}

if (leaks.length > 0) {
  console.error(`Server-only secret found in client bundle:\n${leaks.join("\n")}`);
  process.exit(1);
}
console.log(`OK: ${files} files in ${STATIC_DIR}, no server-only secrets or modules.`);
