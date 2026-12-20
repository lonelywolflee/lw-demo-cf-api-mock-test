# API mock test kit

API 보안 기능을 시험할 때 쓰는 가상의 대상 서비스와 정상 트래픽 생성기. 둘 다 Cloudflare Workers에서 동작한다.

| 폴더 | 내용 |
|---|---|
| [`mock-petstore-service/`](mock-petstore-service) | [Swagger Petstore v3](https://petstore3.swagger.io/) 스키마의 API 19개와 이를 호출하는 가상 펫스토어 화면 |
| [`test-traffic-generator/`](test-traffic-generator) | 정상 호출 시퀀스 8종을 Cron Trigger로 무작위 실행 |

구조는 [ARCHITECTURE.md](ARCHITECTURE.md), 기능 정의는 [plan/FEATURES.md](plan/FEATURES.md), API 스펙은 [docs/openapi.json](docs/openapi.json), 작업 기준은 [AGENTS.md](AGENTS.md).

## 로컬에서 실행

Node.js 22 이상이 필요하다. 먼저 저장소를 받는다.

```bash
git clone https://github.com/lonelywolflee/lw-demo-cf-api-mock-test.git && cd lw-demo-cf-api-mock-test
```

그다음 JWT 서명용 개인 키(ES256)를 담은 `.dev.vars`를 만든다(저장소에 넣지 않는다).

```bash
cd mock-petstore-service && npm run keygen --silent | sed 's/^/JWT_PRIVATE_KEY=/' > .dev.vars
```

그다음 터미널 두 개에서 각각 실행한다.

```bash
cd mock-petstore-service && npm install && npm run dev
```

```bash
cd test-traffic-generator && npm install && npm run dev
```

- 화면: <http://localhost:8787/>
- API: <http://localhost:8787/api/v3/pet/findByStatus?status=available>
- 스키마: <http://localhost:8787/openapi.json> (원본은 `docs/openapi.json`)
- 공개 키: <http://localhost:8787/.well-known/jwks.json>
- 로그인: `POST /api/v3/user/login`에 `{"username":"alex","password":"petstore-demo"}`를 보내면 JWT가 온다.
  변경·주문·개인정보 API는 `Authorization: Bearer <token>` 헤더가 필요하다.

## 확인

```bash
cd mock-petstore-service && npm test
```

```bash
curl -X POST "http://localhost:8788/run?sequence=all&fast=1"
```

```bash
curl "http://localhost:8788/cdn-cgi/handler/scheduled"
```

첫 번째는 19개 operation 스모크 테스트, 두 번째는 시퀀스 8종을 한 번씩 실행, 세 번째는 cron 한 번을 흉내 낸다
(결과는 생성기 터미널에 JSON 한 줄로 찍힌다).

로컬 데이터를 처음 상태로 되돌리려면 `mock-petstore-service/.wrangler` 폴더를 지운다.

## 배포

서비스를 먼저 배포해 주소를 받은 뒤, 그 주소를 생성기의 대상으로 넘겨 배포한다.
서비스의 Worker 이름은 `mock-petstore-service-protected`다(`mock-petstore-service/wrangler.jsonc`의 `name`).
계정이 여러 개면 `CLOUDFLARE_ACCOUNT_ID` 환경 변수로 고른다(설정 파일에는 넣지 않는다).

```bash
cd mock-petstore-service && npm run keygen --silent | npx wrangler secret put JWT_PRIVATE_KEY
```

```bash
cd mock-petstore-service && npx wrangler deploy
```

```bash
cd test-traffic-generator && npx wrangler deploy --var TARGET_BASE_URL:https://mock-petstore-service-protected.<your-subdomain>.workers.dev
```

- `JWT_PRIVATE_KEY`는 처음 한 번만 넣으면 된다. 넣은 뒤에는 값을 다시 읽을 수 없고, 읽을 일도 없다.
- 공개 키는 `https://<서비스 주소>/.well-known/jwks.json`에서 받는다. API Shield의 JWT Validation에는 이 JSON을 그대로 등록한다.
- 키를 바꾸면 `kid`가 바뀌고 이미 발급된 토큰은 모두 무효가 된다. JWT Validation에 등록한 공개 키도 새것으로 바꾼다.
- 생성기를 `--var` 없이 다시 배포하면 대상이 `wrangler.jsonc`의 로컬 기본값으로 돌아간다. 다시 배포할 때도 같은 옵션을 붙인다.
- 새 Cron Trigger는 반영되는 데 최대 15분 걸린다. 그 전에는 실행되지 않는다.
- 배포본에서는 `POST /run` 수동 실행이 꺼져 있다(`403`).
- 생성기 로그 보기: `npx wrangler tail test-traffic-generator`

대상 영역의 보안 설정이 생성기를 챌린지로 막으면, 생성기에 비밀 헤더 값을 넣고 다시 배포한다.

```bash
cd test-traffic-generator && openssl rand -hex 32 | tee /dev/tty | npx wrangler secret put GENERATOR_KEY
```

화면에 찍힌 값을 조건으로 하는 WAF 사용자 지정 규칙을 영역의 규칙 목록 맨 위에 만든다.
조건은 `http.request.headers["x-traffic-generator"][0] eq "<값>"`, 동작은 Skip이다.

- 건너뛸 대상은 챌린지·봇 관련 기능만 고른다. API Shield는 건너뛰지 않아야 생성기 트래픽이 학습과 검증에 쓰인다.
- 차단·챌린지 규칙보다 아래에 두면 그 규칙들이 먼저 막는다.
- Precursor의 Interstitial은 Skip 규칙으로 빠지지 않는다. Precursor 설정의 Interstitial Rules에서 같은 조건으로 끈다.

## 라이선스

[MIT](LICENSE).

`docs/openapi.json`과 그 사본 `mock-petstore-service/public/openapi.json`은 [Swagger Petstore v3](https://petstore3.swagger.io/)의
OpenAPI 문서(Apache License 2.0)를 고쳐 만든 것이다. 이 두 파일은 Apache License 2.0을 따르며, 고친 내용은
[plan/FEATURES.md](plan/FEATURES.md)의 "원본과 다른 점"에 있다.
