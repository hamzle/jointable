# 05. 디자인 시스템 (토큰 · 컴포넌트 · 규칙)

> UI를 만들 때 **이 문서의 토큰만 사용**한다. 임의의 hex 색상, 임의의 radius·그림자 값을 코드에 직접 쓰지 않는다.
> 화면별 명세는 `04-screens.md`. 구현 시 Tailwind 설정(v3 `theme.extend` 또는 v4 `@theme`)에 아래 CSS 변수를 연결한다.

## 1. 디자인 방향

**주제:** 낯선 도시에서 모르는 사람들과 한 테이블에 앉는 저녁. 이 서비스의 핵심 감정은 "설렘"과 "안심"이다.

**한 줄 콘셉트:** *빈자리를 채워 가는 한 상.* 서비스의 중심 정보는 "몇 시에, 몇 자리가 찼는가"이므로, 시간과 자리를 가장 크고 분명하게 보여준다.

**색의 출처 (한국 식탁의 소재에서 가져옴)**

| 이름 | 출처 | 역할 |
|---|---|---|
| 소주 초록 | 소주병 | 주요 행동(참여), 확정 상태 |
| 쪽빛 | 전통 쪽 염색 | 신뢰·인증 배지, 링크 |
| 청자 안개 | 청자의 옅은 빛 | 앱 배경 |
| 불판 호박색 | 불판 위 불씨 | "한 자리가 더 필요함" 신호 |
| 먹 | 먹물 | 본문 텍스트 |

**피하는 것 (의도적으로 선택하지 않음)**

- 크림색 배경 + 테라코타/황토 포인트, 검정 배경 + 형광 포인트 조합
- 모든 요소에 같은 radius와 같은 회색 그림자를 쓰는 동일한 카드 나열
- 대문자 라벨(eyebrow), `A · B · C` 식으로 가운뎃점으로 이어 붙인 메타 문구, 버튼 끝에 붙이는 `→`
- 보라/파랑 그라데이션, 페이지 진입 시 모든 섹션이 위로 떠오르는 애니메이션
- shadcn/ui의 기본 색(중성 회색 + 검정 버튼)을 그대로 쓰는 것 — 반드시 아래 토큰으로 덮어쓴다

**기억에 남길 한 가지: 테이블 미터(Table Meter).** 접시 모양 원으로 자리를 표현해, 찬 자리/성사에 필요한 빈자리/선택 빈자리를 한눈에 보여준다. 나머지 UI는 조용하게 유지한다.

## 2. 색상 토큰

대비는 WCAG AA(본문 4.5:1) 기준으로 골랐으며, 아래 대비비는 근사 계산치다. **구현 후 접근성 검사 도구로 반드시 재확인한다.**

```css
:root {
  /* 브랜드 */
  --jt-soju-600: #0E6B4D;   /* 주요 버튼 배경, 확정 상태 (흰 글자 대비 약 6.5:1) */
  --jt-soju-700: #0B5840;   /* 눌림/호버, tint 위 텍스트 */
  --jt-soju-100: #D9EEE5;   /* 확정 배지 배경, 선택된 칩 */
  --jt-indigo-600: #27388C; /* 인증 배지, 링크 (흰 배경 대비 약 10:1) */
  --jt-indigo-100: #E3E7F7;
  --jt-ember-400: #F2A71B;  /* "한 자리 더 필요" 표시. 배경으로 쓸 때는 먹색 글자만 */
  --jt-ember-100: #FFF1CC;
  --jt-ember-text: #8A5A00; /* ember-100 위 텍스트 (약 5.3:1) */
  --jt-plum-600: #7A3E8E;   /* 여성 전용 */
  --jt-plum-100: #F1E6F5;

  /* 중립 */
  --jt-bg: #EDF2EF;         /* 앱 배경 (청자 안개) */
  --jt-surface: #FFFFFF;    /* 카드·시트 */
  --jt-surface-sunken: #E1EAE5; /* 입력창 배경, 비활성 영역 */
  --jt-border: #CBD7D0;     /* 카드·구분선 (장식) */
  --jt-border-strong: #76857D; /* 입력·선택 상자 테두리 (흰 배경 약 3.9:1, bg 위 약 3.4:1, WCAG 1.4.11) */
  --jt-ink: #1C2331;        /* 본문 (배경 위 약 13:1) */
  --jt-muted: #5C6670;      /* 보조 텍스트 (흰 배경 약 5.9:1, bg 위 약 5.2:1) */
  --jt-disabled: #8A949C;   /* 비활성 텍스트에만 사용 */

  /* 상태 */
  --jt-danger-600: #B42318; /* 오류 텍스트·버튼 (약 6.6:1) */
  --jt-danger-100: #FDECEA;
  --jt-success: var(--jt-soju-600);
  --jt-focus: #27388C;      /* 포커스 링 */
}
```

**의미 매핑 (색만으로 의미를 전달하지 않는다 — 항상 아이콘과 텍스트를 함께)**

| 의미 | 색 | 아이콘(lucide) |
|---|---|---|
| 참여/확정 | soju | `CircleCheck` |
| 인증됨(SNS·본인) | indigo | `BadgeCheck` |
| 한 자리 더 필요(성사 전) | ember | `Armchair` 또는 `UserPlus` |
| 여성 전용 | plum | `ShieldCheck` |
| 마감(Full) | sunken + ink | `Lock` |
| 취소·오류 | danger | `CircleAlert` |

**사용 규칙**

- 한 화면에서 강한 채움 색(soju 채움)은 주요 행동 1개에만 쓴다. 카드 안의 참여 버튼은 윤곽선(outline) 스타일이다.
- 순수 `#000`, `#FFF` 배경을 앱 배경으로 쓰지 않는다(카드/시트 `surface`는 흰색).
- MVP는 라이트 모드 단일. 다크 모드는 후속.

## 3. 타이포그래피

**폰트:** Pretendard Variable 단일 패밀리(한글·영문 공용, 자체 호스팅, 서브셋·`font-display: swap`). 일본어·중국어 로케일은 해당 로케일 폰트를 앞에 둔다.

- 구현(JT-002): `pretendard` 패키지의 `pretendardvariable-dynamic-subset.css`를 `globals.css`에서 import한다. 유니코드 범위별 92개 조각이라 화면에 필요한 조각만 내려받는다. `next/font/local`은 `unicode-range` 분할을 지원하지 않아 쓰지 않는다(단일 파일 2MB).
- `Pretendard JP Variable`은 아직 설치하지 않았다. ja 로케일은 Hiragino Sans, Noto Sans JP로 대체된다.

```css
:root {
  --jt-font: "Pretendard Variable", Pretendard, system-ui, -apple-system, "Apple SD Gothic Neo",
             "Noto Sans KR", sans-serif;
}
:lang(ja) { --jt-font: "Pretendard JP Variable", "Hiragino Sans", "Noto Sans JP", system-ui, sans-serif; }
:lang(zh) { --jt-font: "PingFang SC", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif; }
```

**서체의 역할:** 개성은 서체 교체가 아니라 **시간 숫자의 처리**에서 만든다. 모임 시작 시각(`18:30`)이 카드의 첫 번째 시각 요소다. 굵은 두께와 고정폭 숫자(`tabular-nums`)로 크게 보여준다.

| 토큰 | 크기/행간 | 두께 | 용도 |
|---|---|---|---|
| `time` | 28 / 32 | 800, `tabular-nums`, 자간 -0.01em | 카드·상세의 시작 시각 |
| `code` | 48 / 56 | 800, `tabular-nums`, 자간 0.12em | 호스트가 보여 주는 6자리 체크인 코드(테이블 건너편에서도 읽히게, JT-404) |
| `title-lg` | 22 / 28 | 700 | 화면 제목 |
| `title` | 18 / 24 | 700 | 모임 제목, 섹션 제목 |
| `body` | 16 / 1.6 | 400 | 본문 |
| `body-sm` | 14 / 1.5 | 400 | 보조 설명, 장소 정보 |
| `label` | 14 / 20 | 600 | 버튼, 칩, 입력 라벨 (대문자 변환 금지) |
| `caption` | 12 / 16 | 500 | 최소 크기. 이보다 작게 쓰지 않는다 |

- 문장은 **sentence case**. 영어 UI에서 ALL CAPS 라벨을 쓰지 않는다.
- 문자열 길이가 로케일마다 30~40% 달라지므로 고정 너비 컨테이너를 쓰지 않는다. 한 줄 말줄임보다 줄바꿈을 우선한다.
- 글꼴 크기 200% 확대에서도 레이아웃이 깨지지 않아야 한다.

## 4. 레이아웃·간격·형태

- **모바일 단일 컬럼**, `max-w-md`(448px) 중앙 정렬. 데스크톱(≥768px)에서도 동일 폭 컬럼을 가운데 두고 양옆은 `--jt-bg` 배경. 다단 레이아웃은 MVP에서 만들지 않는다.
- 정렬은 **왼쪽 정렬**이 기본. 가운데 정렬은 빈 상태·성공 화면에만 쓴다.
- 화면 좌우 패딩 16px. 간격 단위는 4px 배수: `4, 8, 12, 16, 20, 24, 32, 48`.
- 터치 영역 **최소 44×44px**. 하단 영역은 `env(safe-area-inset-bottom)`을 더한다. 높이 100% 레이아웃은 `dvh` 사용.

**radius는 위계에 따라 다르게 쓴다** (전부 같은 값 금지)

| 토큰 | 값 | 용도 |
|---|---|---|
| `--jt-r-plate` | 50% | 테이블 미터의 접시 |
| `--jt-r-chip` | 999px | 칩, 배지, 상태 알약 |
| `--jt-r-input` | 12px | 입력창, 버튼 |
| `--jt-r-card` | 16px | 모임 카드 |
| `--jt-r-sheet` | 28px (위쪽 모서리만) | 바텀시트 |

**깊이:** 카드는 그림자 없이 `1px solid var(--jt-border)` + 흰색 surface. 그림자는 떠 있는 요소에만 쓴다.

**입력 테두리:** 글 입력, 선택 상자, 국가 검색, 체크인 코드 칸은 `border-strong`을 쓴다. 입력의 경계는 무엇을 조작하는지 알려 주는 정보라 비텍스트 대비 3:1(WCAG 1.4.11)이 필요하다. 카드·구분선·선택 전 칩처럼 문구로 구분되는 요소는 `border` 그대로 둔다(JT-904).

```css
--jt-shadow-sheet: 0 -8px 32px rgba(28, 35, 49, 0.16);
--jt-shadow-toast: 0 8px 24px rgba(28, 35, 49, 0.18);
```

## 5. 모션

- 모션은 **사용자의 행동이나 실시간 변화에 응답할 때만** 쓴다. 페이지 진입 애니메이션, 카드 호버 효과는 만들지 않는다.
- 시간: `--jt-dur-fast: 120ms`, `--jt-dur-base: 220ms`, 이징 `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- 허용되는 모션
  - 바텀시트 열림/닫힘(220ms 슬라이드)
  - **자리 채워짐**: 실시간으로 인원이 늘면 새 접시가 0.85 → 1로 커지고 안내 문구가 교차 전환된다
  - 참여·체크인 성공 시 버튼 영역이 확인 상태로 바뀌는 전환
- `prefers-reduced-motion: reduce`이면 모든 전환을 즉시 전환으로 바꾼다.

## 6. 핵심 컴포넌트 명세

### 6.1 TableMeter (테이블 미터)

모임의 자리 상태를 접시 원으로 표현한다. 입력: `joined`, `min`, `max`, `participants[]`(이니셜, 호스트 여부).

| 자리 종류 | 표현 |
|---|---|
| 찬 자리 | `soju-600` 채움 원 + 흰색 이니셜(14px, 700). 호스트는 `indigo-600` 2px 바깥 링 |
| 성사에 필요한 빈자리 (1~`min`번째 중 빈 곳) | 투명 원 + `ember-400` 2px 점선 링 |
| 선택 빈자리 (`min` 초과 ~ `max`) | 투명 원 + `border` 1.5px 점선 링 |

- 크기: 카드 28px, 상세 36px, 간격 6px. 12자리가 넘으면 줄바꿈.
- 확정되면(`joined >= min`) 필요 빈자리가 사라지므로 점선 호박색 링이 없어지는 것이 곧 "확정" 신호다.
- 접근성: 컨테이너에 `role="img"`와 `aria-label`("6자리 중 3자리가 찼어요. 확정까지 1명 더 필요해요.").
- 문구는 두 줄로 분리한다(가운뎃점으로 잇지 않음). 예: 1줄 "6자리 중 3자리가 찼어요", 2줄 "1명이 더 오면 확정돼요" / 확정 후 "확정됨, 2자리 남았어요".

### 6.2 SlotCard (모임 카드)

위에서 아래 순서: ① 시작 시각(`time` 토큰) + 날짜 라벨 / 상태 알약 ② 제목(`title`, 2줄 말줄임) ③ 장소명 + 도보 시간 또는 집결지(`body-sm`, muted) ④ TableMeter + 두 줄 문구 ⑤ 호스트 ProfileChip ⑥ 태그 칩 ⑦ 행동 버튼.

- 배경 `surface`, 테두리 `border`, radius `r-card`, 내부 패딩 16.
- 카드 전체가 상세로 이동하는 링크이고, 버튼은 별도 포커스 대상이다.
- 상태에 따라 행동 버튼이 달라진다. 세부 규칙은 `04-screens.md` S2.

### 6.3 StatusPill

| 상태 | 배경/글자 | 아이콘 | 문구 |
|---|---|---|---|
| open | `ember-100` / `ember-text` | `UserPlus` | "N명 더 필요해요" |
| confirmed | `soju-100` / `soju-700` | `CircleCheck` | "확정됨" |
| full | `surface-sunken` / `ink` | `Lock` | "마감" |
| cancelled | `danger-100` / `danger-600` | `CircleAlert` | "취소됨" |

### 6.4 ProfileChip / TrustBadge

- ProfileChip: 국기 이모지 + 국가 코드(국기가 안 보이는 환경 대비, 예: `US`) + first name + 연령대 + 성별 아이콘 + 방문 인증 횟수("방문 인증 4회").
- TrustBadge: `indigo-100` 배경 + `indigo-600` 글자와 `BadgeCheck`. 종류는 "계정 인증"(SNS), "본인 인증".
- "제휴 점포"(D-21j, JT-312b): 운영자가 제휴 장소에 연결한 점포 계정. `soju-100` 배경 + `soju-700` 글자와 `Handshake`(VenueBadge 제휴와 같은 색). 다른 배지보다 앞에 둔다. 탭하면 "JoinTable이 점포를 확인하고 제휴 장소에 연결했어요. 안전을 보장하지는 않아요."
- 호스트가 셋 다 없으면 "계정 미확인"(D-21): `surface-sunken` 배경 + `muted-foreground` 글자와 `CircleHelp`. 탭하면 "호스트가 SNS 계정을 입력했지만 본인 계정인지는 확인하지 않았어요. 참여하기 전에 계정을 열어 보세요."
- 배지를 탭하면 설명 시트가 열린다: "계정이 본인 소유임을 확인했어요. 안전을 보장하는 것은 아니에요." (과장 금지)

### 6.5 버튼

| 종류 | 스타일 | 용도 |
|---|---|---|
| Primary | `soju-600` 채움, 흰 글자, `r-input`, 높이 48 | 화면당 1개의 주요 행동(상세의 참여, 개설 완료) |
| Secondary | 흰 배경 + `soju-600` 1.5px 윤곽선 + `soju-700` 글자 | 카드 안 참여 버튼 |
| Quiet | 배경 없음, `indigo-600` 글자 | 보조 링크 |
| Destructive | `danger-600` 윤곽선/채움 | 취소, 차단 |

- 라벨은 구체적인 동사구: "Join this table", "Swap and join", "Host a table". "Submit", "OK" 금지.
- 처리 중에는 스피너 + 중복 탭 차단(비활성). **참여·개설·체크인은 낙관적 UI를 쓰지 않는다**(서버 응답을 기다린다).

### 6.6 BottomSheet

위쪽 radius `r-sheet`, 상단 그랩바, 최대 높이 92dvh, 배경 막 `ink` 40%, 포커스 트랩, ESC·뒤로가기로 닫힘, 하단 safe-area 패딩. 폼이 긴 경우 스크롤 영역과 하단 고정 행동 영역을 분리한다.

### 6.7 그 외

| 컴포넌트 | 규칙 |
|---|---|
| FilterChips | 가로 스크롤, 선택 시 `soju-100` 배경 + `soju-700` 글자 + 체크 아이콘 |
| WomenOnlyTag | `plum-100` / `plum-600` + `ShieldCheck`, 문구 "Women only" |
| BenefitCard | locked(회색, "N명 더 체크인하면 열려요") / active(soju 테두리) / used(회색 + 사용 시각) |
| SocialShareToggle | 기본 꺼짐. 라벨 "이 모임에 내 SNS 공개", 아래에 누가 볼 수 있는지 한 줄 설명 |
| Toast | 하단 탭바 위 16px, 4초, 성공/오류 아이콘 포함, `aria-live="polite"` |
| EmptyState | 가운데 정렬, 선 아이콘 + 한 문장 + 다음 행동 버튼. 일러스트는 MVP에서 만들지 않는다 |
| Skeleton | `surface-sunken` 블록, 반짝임 애니메이션 없음(정적) |
| VenueBadge | 장소 출처 배지. 제휴는 `soju-100`/`soju-700` + `Handshake` 아이콘 "JoinTable partner", 운영자가 확인한 비제휴는 `indigo-100`/`indigo-600` + `BadgeCheck` "Checked with the venue", 점포 호스트의 자기 점포는 `surface-sunken`/`ink` + `Store` "Host's store"(JT-312), 개인 호스트가 직접 입력한 장소는 `surface-sunken`/`ink` + `MapPinned` "Not a partner place"(JT-313). 공공 장소는 배지 없음. 사실만 표기하고 "안전 보장" 같은 표현은 쓰지 않는다 |
| RequestStatusPill | 장소 요청 상태. 대기·확인 중은 `ember-100`(확인 중은 `Clock` 아이콘), 승인은 `soju-100`, 불가·만료·취소는 `surface-sunken`(`Ban` 아이콘) |
| InAppBrowserBanner | `ember-100` 배경 상단 고정, "Open in your browser to sign in" + 열기 버튼 |
| TabBar | 4개(Tables, My, Alerts, Me), 높이 56 + safe-area, 선택 탭은 `soju-700` 글자와 채워진 아이콘 |

## 7. 아이콘·이미지

- 아이콘은 `lucide-react`만 사용한다(선 두께 1.75 통일). 이모지는 **국기에만** 사용한다.
- MVP에는 일러스트·사진 에셋이 없다. 장소 사진은 `venues`에 이미지 컬럼이 생길 때까지 표시하지 않는다.
- 로고는 텍스트 워드마크 "JoinTable"(`title-lg`, 800)을 임시로 사용한다.

## 8. 접근성 체크리스트

확인 방법(자동 검사, 수동 점검표, 대비 재확인 결과)은 `docs/07-accessibility.md`.

- [ ] 모든 텍스트 대비 4.5:1 이상(큰 글씨 3:1). 색만으로 상태를 구분하지 않는다
- [ ] 입력 경계와 포커스 링은 인접 색과 3:1 이상(`border-strong`, `focus`). TableMeter의 ember 점선(약 2:1)은 같은 정보를 문구가 전하므로 예외(JT-904 결정)
- [ ] 키보드와 스크린리더로 모든 행동 가능, 포커스 링 `2px solid var(--jt-focus)` + offset 2px
- [ ] 터치 영역 44px 이상
- [ ] 폼 입력에 보이는 라벨, 오류는 입력 옆에 문구로 표시하고 `aria-describedby` 연결
- [ ] `<html lang>`을 현재 로케일로 설정
- [ ] 실시간 변화(자리 수, 상태)는 `aria-live="polite"`로 알림
- [ ] `prefers-reduced-motion` 존중
- [ ] 200% 글꼴 확대, 가로 스크롤 없음

## 9. AI 구현 시 금지 사항 (요약)

- 토큰에 없는 색·radius·그림자 값 사용
- 같은 스타일의 카드를 무한 반복하는 단조로운 화면 (위계: 시각 → 제목 → 자리 → 행동 순으로 구분)
- 대문자 라벨, 가운뎃점 메타 문구, 버튼 끝 화살표, 장식용 그라데이션
- 페이지 진입 애니메이션, 모든 카드에 호버 효과
- 사용자 문구 하드코딩(반드시 `messages/*.json` 키 사용)

## 10. Tailwind 클래스 이름 (구현 매핑)

`src/app/globals.css`의 `@theme`가 Tailwind **기본 팔레트·radius·그림자·글자 크기를 모두 비우고** 아래 이름만 만든다. 없는 클래스는 Tailwind가 조용히 무시하므로, ESLint 규칙 `jt/no-raw-design-values`(`eslint/jt-design-tokens.mjs`)가 hex·임의 값·기본 이름을 오류로 잡는다.

| 종류 | 클래스 | 비고 |
|---|---|---|
| 색 (토큰 이름) | `soju-600/700/100` `indigo-600/100` `ember-400/100` `ember-text` `plum-600/100` `bg` `surface` `surface-sunken` `border` `border-strong` `ink` `disabled` `danger-600/100` `success` `focus` | 예: `bg-surface`, `text-ink`, `border-border` |
| 색 (shadcn 의미 이름) | `background` `foreground` `card` `popover` `primary` `secondary` `accent` `muted` `destructive` (+ `-foreground`) `input` `ring` | shadcn 컴포넌트용. 모두 위 토큰을 가리킨다 |
| 보조 텍스트 | `text-muted-foreground` | `--jt-muted`. **`muted`는 shadcn 관례대로 가라앉은 배경**(`--jt-surface-sunken`)이다 |
| 글자 | `text-time` `text-code` `text-title-lg` `text-title` `text-body` `text-body-sm` `text-label` `text-caption` | 크기·행간·두께가 함께 적용된다. 시각은 `tabular-nums`를 함께 쓴다 |
| radius | `rounded-plate` `rounded-chip` `rounded-input` `rounded-card` `rounded-t-sheet` | |
| 그림자 | `shadow-sheet` `shadow-toast` | 떠 있는 요소에만 |
| 모션 | `ease-jt`, `duration-(--jt-dur-fast)`, `duration-(--jt-dur-base)` | |

shadcn 컴포넌트를 들여올 때(`components.json` 설정됨) 다음을 바꾼다: `rounded-md` 등 → `rounded-input`, `text-sm` 등 → `text-label`/`text-body-sm`, `shadow-xs` → 삭제, `text-white` → `text-primary-foreground`, `focus-visible:ring-*`·`outline-none` → 삭제(전역 `:focus-visible` 사용), `dark:` → 삭제(MVP는 라이트 모드).
