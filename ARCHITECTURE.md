# 구조

두 개의 Worker로 이루어진다. 하나는 시험 대상이 되는 가상 펫스토어이고, 다른 하나는 그 서비스를 정상 사용자처럼 호출하는 생성기다.

## 전체 그림

```mermaid
flowchart LR
    subgraph GEN["test-traffic-generator (Worker)"]
        CRON(["Cron Trigger<br/>매분"])
        PICK["시퀀스 무작위 선택<br/>1~3개"]
        SEQ["시퀀스 세트<br/>정상 흐름 8종"]
        CRON --> PICK --> SEQ
    end

    BROWSER(["브라우저 사용자"])

    subgraph EDGE["대상 도메인 앞단 (배포 시)"]
        SEC["API 보안 기능<br/>탐지 · 스키마 검증 · 시퀀스 분석"]
    end

    subgraph SVC["mock-petstore-service (Worker)"]
        ROUTE{"경로"}
        ASSETS["Static Assets<br/>화면 · openapi.json · 그림"]
        API["API 진입점<br/>/api/v3/*"]
        DO[("Durable Object<br/>PetStore 1개<br/>pets · orders · users")]
        ROUTE -- "그 외" --> ASSETS
        ROUTE -- "/api/* · jwks.json" --> API --> DO
    end

    SEQ -- "HTTPS 요청<br/>TARGET_BASE_URL" --> SEC
    BROWSER --> SEC
    SEC --> ROUTE
    ASSETS -. "fetch('/api/v3/...')" .-> API
```

로컬에서는 `EDGE` 구간이 없고, 생성기(`localhost:8788`)가 서비스(`localhost:8787`)를 직접 호출한다.

## mock-petstore-service

```
mock-petstore-service/
├── wrangler.jsonc        # assets, Durable Object 바인딩
├── src/
│   ├── index.js          # Worker 진입점: /api/* 는 Durable Object 로 넘기고, 공개 키(jwks.json)는 직접 응답한다
│   ├── store.js          # PetStore Durable Object: 라우팅, 인증 확인, 입력 확인, 19개 operation
│   ├── auth.js           # JWT(ES256) 발급·검증과 공개 키(JWKS), Web Crypto 사용
│   └── seed.js           # 초기 데이터 (pets 12, users 3, orders 3)
├── .dev.vars.example     # 로컬 비밀 값 형식 (JWT_PRIVATE_KEY)
├── scripts/keygen.mjs    # 새 ES256 개인 키(JWK) 출력: npm run keygen
├── public/               # Static Assets: 화면, openapi.json(docs/openapi.json 사본), 그림
├── art/                  # 그림 원본: draw.mjs(SVG 생성), render.sh(jpg·webp 변환)
└── test/smoke.mjs        # 19개 operation 스모크 테스트
```

**요청 흐름**

1. 요청이 Worker에 들어온다. `wrangler.jsonc`의 `run_worker_first` 때문에 `/api/*`와 `/.well-known/jwks.json`만 Worker 코드로 가고,
   나머지는 코드 실행 없이 Static Assets가 바로 응답한다.
2. `src/index.js`는 `/.well-known/jwks.json`이면 개인 키에서 뽑은 공개 키를 바로 돌려준다.
   나머지는 이름이 고정된(`"store"`) Durable Object 하나를 찾아 요청을 그대로 넘긴다.
3. `src/store.js`가 메서드와 경로로 operation을 찾고, 토큰이 필요한 operation이면 `Authorization: Bearer` 헤더의 JWT를
   `src/auth.js`로 검증하고(서명, 만료, 폐기 여부, 사용자 존재, 본인 계정 여부), 펫과 주문이면 요청자가 소유자인지 보고, 입력을 확인하고, 저장소를 읽거나 쓴 뒤 JSON으로 응답한다.

**Durable Object를 쓰는 이유**

- 시퀀스는 `POST /pet` 다음에 `GET /pet/{id}`를 부르는 식으로 이어진다. 두 요청이 같은 데이터를 봐야 정상 흐름이 `200`으로 끝난다.
- Worker의 전역 변수는 인스턴스마다 따로 있고 언제든 사라진다. Durable Object는 이름 하나에 인스턴스 하나가 보장되고 저장소가 붙어 있다.
- 따로 만들 리소스(데이터베이스, 네임스페이스)가 없다. `wrangler.jsonc`의 바인딩과 마이그레이션 한 줄이면 된다.

**저장 형태**

Durable Object 저장소에 키-값으로 둔다. 종류별 접두사를 쓴다.

| 키 | 값 |
|---|---|
| `pet:<id>` | Pet 객체와 소유자(만든 사용자 이름) |
| `order:<id>` | Order 객체와 소유자 |
| `user:<username>` | User 객체 |
| `seq:pet`, `seq:order`, `seq:user` | 다음 자동 ID (1000부터) |
| `seededAt` | 초기 데이터를 마지막으로 되돌린 시각 |
| `seedVersion` | 저장된 초기 데이터의 판 번호. 코드의 값과 다르면 바로 다시 되돌린다 |
| `revoked:<jti>` | 로그아웃·탈퇴로 폐기한 토큰의 만료 시각 (만료 뒤 정리) |

종류별로 최대 개수(기본 300)를 넘으면 초기 데이터가 아닌 것 중 가장 먼저 만든 것부터 지운다.
초기 데이터는 1시간마다 원래 값으로 되돌린다. 누가 지우거나 고쳐도 한 시간 안에 돌아오므로 가게가 비지 않고, 생성기가 쓰는 계정도 유지된다.

읽기는 Durable Object 메모리의 `Map`에서 하고, 변경은 저장소에 바로 함께 쓴다.

## test-traffic-generator

```
test-traffic-generator/
├── wrangler.jsonc        # cron "* * * * *", vars
└── src/
    ├── index.js          # scheduled(): 선택과 실행 / fetch(): 상태 확인과 수동 실행
    ├── sequences.js      # 시퀀스 세트 (정상 흐름 8종)
    └── client.js         # 대상 호출 도우미: 토큰과 생성기 헤더 붙이기, 단계 사이 대기, 결과 기록
```

**실행 흐름**

```mermaid
sequenceDiagram
    participant C as Cron Trigger
    participant G as generator
    participant S as mock-petstore-service
    C->>G: scheduled()
    G->>G: 시퀀스 1~3개 무작위 선택 (가중치)
    loop 선택한 시퀀스마다
        G->>S: 단계 1 (예: POST /user/login, JSON 본문)
        S-->>G: 200 + JWT
        Note over G: 0.2~1.5초 대기 (사람의 간격 흉내)
        G->>S: 단계 2…n (Authorization: Bearer 토큰)
        S-->>G: 200
    end
    G->>G: 결과를 JSON 로그로 남김
```

- 시퀀스 하나는 API를 차례로 호출하는 함수 하나(`run`)다. 앞 단계의 응답(만든 ID, 토큰 등)을 다음 단계가 쓴다.
- 화면에 보이는 데이터(펫)는 만든 시퀀스가 끝에서 지운다. 그래서 진열은 초기 12마리 안팎으로 유지된다.
  가입한 고객 계정과 그 주문은 남겨 두고 서비스의 상한에 맡긴다.
- cron 한 번에 보내는 요청은 많아야 27개(시퀀스 3개 × 최대 9단계)라 Worker의 하위 요청 한도 안에 들어온다.
- 상태를 저장하지 않는다. 결과는 로그로만 남긴다.
- `global_fetch_strictly_public` 호환성 플래그를 켠다. 생성기의 요청이 외부 인터넷에서 온 요청과 같은 경로로 들어가
  대상 앞단의 보안 기능을 거친다. 이 플래그가 없으면 같은 계정의 `workers.dev`(또는 같은 영역)에 있는 Worker를 부를 때
  오류 1042로 막히고, 영역 안으로 부르면 보안 설정을 건너뛴다.

## 설정 값

| Worker | 이름 | 뜻 | 로컬 기본값 |
|---|---|---|---|
| generator | `TARGET_BASE_URL` | 대상 서비스 주소 | `http://localhost:8787` |
| generator | `SEQUENCES_PER_RUN` | 한 번에 실행할 시퀀스 수 범위 | `1-3` |
| generator | `STEP_PAUSE_MS` | 단계 사이 대기 시간 범위(ms) | `200-1500` |
| generator | `ALLOW_MANUAL_RUN` | `POST /run` 수동 실행 허용 | `false` (`npm run dev`에서는 `true`) |
| generator | `GENERATOR_KEY` (비밀 값, 선택) | 있으면 모든 요청에 `x-traffic-generator: <값>` 헤더를 붙인다. 대상 영역의 WAF Skip 규칙이 이 값으로 생성기 트래픽만 챌린지에서 뺀다 | 없음 |
| service | `MAX_RECORDS` | 종류별 최대 저장 개수 | `300` |
| service | `TOKEN_TTL_SECONDS` | JWT 유효 시간(초, 최소 60) | `3600` |
| service | `JWT_PRIVATE_KEY` (비밀 값) | JWT 서명용 EC P-256 개인 키(JWK 한 줄). 공개 키는 `/.well-known/jwks.json` | `.dev.vars`에서 읽음. 배포본은 `wrangler secret put` |
