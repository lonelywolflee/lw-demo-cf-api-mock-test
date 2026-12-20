# AGENTS.md

이 저장소에서 작업하는 사람과 AI 에이전트가 따르는 기준이다.

## 저장소의 목적

API 보안 기능(API 탐지, 스키마 검증, 시퀀스 분석, rate limiting 등)을 시험할 때 쓸 수 있는
**가상의 대상 서비스**와 **정상 트래픽 생성기**를 제공한다. 두 프로그램 모두 Cloudflare Workers 위에서 동작한다.

| 폴더 | 내용 |
|---|---|
| `mock-petstore-service/` | [Swagger Petstore v3](https://petstore3.swagger.io/) 공개 스키마의 API와 이를 쓰는 가상 펫스토어 화면 (Worker + Static Assets + Durable Object) |
| `test-traffic-generator/` | 정상 호출 시퀀스 세트를 Cron Trigger로 무작위 실행하는 Worker |
| `docs/` | 이 서비스에 맞춘 최종 OpenAPI 스펙(`openapi.json`) |
| `plan/` | 작업 계획(`PLAN.md`)과 기능 설계(`FEATURES.md`) |
| `ARCHITECTURE.md` | 구조 다이어그램과 해설 |

## 원칙

1. **단순하게.** 목적에 필요한 것만 만든다. 프레임워크, 빌드 단계, 추가 의존성은 꼭 필요할 때만 넣는다.
   런타임 의존성은 없고 개발 의존성은 `wrangler` 하나다.
2. **공개 가능하게.** 특정 회사, 고객, 사람, 내부 시스템 이름을 코드, 문서, 커밋 메시지, 샘플 데이터에 쓰지 않는다.
   계정 ID, 토큰, 실제 도메인도 넣지 않는다. 예시 주소는 `.example` 도메인을 쓴다.
3. **외부 저작물을 넣지 않는다.** 남이 만든 사진, 일러스트, 아이콘, 글꼴 파일, CSS·JS 라이브러리나 UI 키트를 저장소에 넣지 않는다.
   그림은 `mock-petstore-service/art/draw.mjs`로 직접 그리고, 글꼴은 시스템 글꼴 스택을 쓰고, 화면 코드는 직접 쓴다.
4. **스키마가 기준.** API는 Petstore v3 OpenAPI 문서의 경로, 메서드, 파라미터, 응답 형태를 따른다.
   의도적으로 다른 부분은 `plan/FEATURES.md`의 "원본과 다른 점"에 적는다.
5. **정상 트래픽만.** 트래픽 생성기는 정상 사용자 흐름만 만든다. 공격 트래픽은 이 저장소의 범위가 아니다.
6. **배포는 지시가 있을 때만.** `wrangler deploy`를 포함해 원격 계정을 바꾸는 명령은 명시적인 요청 없이 실행하지 않는다.
   검증은 로컬(`wrangler dev`)에서 한다.

## 코드 규칙

- 일반 JavaScript(ES modules), 빌드 단계 없음. Workers 런타임 표준 API만 쓴다.
- 설정은 `wrangler.jsonc`. 환경별 값은 `vars`로 두고 코드에 박지 않는다.
- 응답은 JSON. 오류는 Petstore의 `ApiResponse` 형태 `{ code, type, message }`.
- 인증은 `POST /user/login`이 주는 JWT를 `Authorization: Bearer`로 받는다. 서명 방식은 ES256이고, 개인 키 `JWT_PRIVATE_KEY`는 비밀 값이며
  `.dev.vars`(로컬)나 `wrangler secret put`(배포)으로만 넣고 저장소에 쓰지 않는다.
- API를 바꾸면 `docs/openapi.json`을 고치고 `mock-petstore-service/public/openapi.json`에 복사한다.
- 화면(`mock-petstore-service/public/`)은 정적 HTML/CSS/JS이며 같은 출처의 `/api/v3`만 호출한다.

## 로컬 실행과 확인

```bash
cd mock-petstore-service && npm run keygen --silent | sed 's/^/JWT_PRIVATE_KEY=/' > .dev.vars   # 로컬 서명 키 (처음 한 번)
cd mock-petstore-service && npm install && npm run dev      # http://localhost:8787
cd test-traffic-generator && npm install && npm run dev     # http://localhost:8788
```

```bash
cd mock-petstore-service && npm test                         # 19개 operation과 인증·소유자 규칙 스모크 테스트 (dev 서버 필요)
curl "http://localhost:8788/cdn-cgi/handler/scheduled"       # cron 1회 실행
```

변경 후에는 위 두 확인을 통과시킨다. 구조나 기능이 바뀌면 `ARCHITECTURE.md`와 `plan/FEATURES.md`를 함께 고친다.

## Git 규칙

gitflow를 따른다. `main`은 배포된 상태, `develop`은 통합 브랜치다.

- 작업은 `develop`에서 `feature/<이름>` 브랜치를 따서 하고, 끝나면 `develop`에 `--no-ff`로 병합한다. `main`과 `develop`에 직접 커밋하지 않는다.
- 커밋 하나는 목적 하나만 담는다. 여러 목적이 섞였으면 커밋을 나눈다.
- 커밋 메시지는 `<type>(<scope>): <요약>` 형식이며 영어로 쓴다.
  - type은 `feat`(기능), `fix`(버그 수정), `docs`(문서), `chore`(설정, 빌드, 의존성) 중 하나다.
  - scope는 바뀐 영역이다. `service`(mock-petstore-service), `generator`(test-traffic-generator), `spec`(docs/openapi.json) 중에서 고르고, 저장소 전체에 걸치면 생략한다.
  - 예: `fix(service): keep the password when updateUser gets null`, `docs: add git workflow rules`
- push와 `main` 병합은 사용자가 요청할 때만 한다.
