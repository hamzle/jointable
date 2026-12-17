# JoinTable

외국인 여행자와 현지인이 소그룹 모임을 열고 합류하는 모바일 웹(PWA). 작업 규칙은 `CLAUDE.md`, 설계는 `docs/`를 본다.

## 준비물

- Node.js 22, pnpm 10
- Docker (로컬 Supabase용)

## 처음 실행

```bash
pnpm install
pnpm supabase start          # 로컬 Supabase (Docker)
pnpm supabase db reset       # supabase/migrations + seed 재적용
pnpm gen:types               # src/types/database.ts 생성
cp .env.example .env.local   # 값은 `pnpm supabase status`에서 확인
pnpm dev
```

## 스크립트

| 명령 | 내용 |
|---|---|
| `pnpm dev` | 개발 서버 |
| `pnpm build` | 프로덕션 빌드 |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | 라우트 타입 생성 후 `tsc --noEmit` |
| `pnpm test` | Vitest |
| `pnpm gen:types` | 로컬 DB에서 `src/types/database.ts` 생성 (직접 수정 금지) |
