# 작업 계획

## 목표

1. **mock-petstore-service**: Swagger Petstore v3 공개 스키마의 API 19개와, 그 API를 실제로 호출하는 가상 펫스토어 화면.
2. **test-traffic-generator**: 정상 호출 시퀀스 세트를 일정 주기로 무작위 선택해 실행하는 프로그램.

둘을 함께 쓰면 API 보안 기능이 "정상 사용 패턴"을 학습할 재료(엔드포인트, 스키마, 호출 순서, 세션)가 계속 쌓인다.

## 범위

| 포함 | 제외 |
|---|---|
| Petstore v3의 모든 operation (JSON) | XML, form-urlencoded 본문 |
| 상태 저장 (생성한 것을 다시 조회 가능) | 실제 결제 |
| 로그인과 토큰(JWT) 검사, 펫·주문 소유자 확인 | 역할 구분(직원·고객) |
| 정상 사용자 흐름 트래픽 | 공격·비정상 트래픽 생성 |
| 로컬 실행과 검증 | 배포 (별도 지시가 있을 때) |

## 단계

| # | 단계 | 산출물 | 완료 기준 |
|---|---|---|---|
| 1 | 작업 기준과 계획 | `AGENTS.md`, `CLAUDE.md`, `plan/PLAN.md` | 문서 작성 |
| 2 | 구조 설계 | `ARCHITECTURE.md` | 다이어그램과 해설 |
| 3 | 기능 설계 | `plan/FEATURES.md` | API 계약, 화면 기능, 시퀀스 세트 정의 |
| 4 | API 구현 | `mock-petstore-service/src/` | 19개 operation 스모크 테스트 통과 |
| 5 | 화면 구현 | `mock-petstore-service/public/` | 화면의 모든 동작이 로컬 API로 수행됨, 디자인 점검 통과 |
| 6 | 트래픽 생성기 구현 | `test-traffic-generator/src/` | 모든 시퀀스가 로컬 대상에 대해 2xx로 끝남 |
| 7 | 로컬 통합 확인 | 실행 기록 | cron 수동 실행으로 시퀀스가 무작위 선택·실행됨 |

## 결정 사항

- **Worker 하나에 API와 화면을 함께 둔다.** `/api/*`는 Worker 코드가, 그 외 경로는 Static Assets가 응답한다.
- **상태는 Durable Object 한 개에 둔다.** 시퀀스는 "만든 것을 바로 다시 읽는" 흐름이라 요청마다 같은 데이터를 봐야 한다.
  Worker 메모리는 인스턴스마다 달라 이를 보장하지 못한다. 별도 데이터베이스를 만들 필요 없이 Worker 설정만으로 끝난다.
- **데이터는 상한을 둔다.** 생성기가 계속 돌아도 저장소가 무한히 커지지 않게 종류별 최대 개수를 넘으면 오래된 것부터 지운다.
- **생성기는 대상 주소만 알면 된다.** `TARGET_BASE_URL` 변수 하나로 대상을 바꾼다.

## 배포 때 확인한 것과 남은 것

- 생성기 요청이 대상 앞단의 보안 기능을 거치도록 생성기에 `global_fetch_strictly_public` 플래그를 켰다. 이 플래그가 없으면 같은 계정의
  `workers.dev` 주소 호출이 오류 1042로 막힌다.
- 대상 앞단에 보안 기능을 붙이려면 서비스를 계정의 영역(zone)에 연결해야 한다. `workers.dev` 주소에는 영역 단위 보안 설정을 걸 수 없다.
  이때 생성기의 `TARGET_BASE_URL`도 그 도메인으로 바꾼다.
- 대상 영역의 보안 설정(챌린지, 봇 차단)이 생성기를 막으면, 생성기에 `GENERATOR_KEY`를 넣고 영역에 WAF Skip 규칙을 만든다.
  조건은 `x-traffic-generator` 헤더 값, 건너뛸 대상은 챌린지·봇 관련 기능만이다. API Shield 기능은 건너뛰지 않는다.
  - Skip 규칙은 차단·챌린지 규칙보다 위에 둔다. 아래에 있으면 위의 규칙이 먼저 막는다.
  - Bot Fight Mode(무료 플랜)는 Skip 규칙으로 뺄 수 없으니 꺼야 한다.
  - Precursor의 Interstitial도 Skip 규칙으로 빠지지 않는다. Precursor 설정의 Interstitial Rules에서 같은 헤더 조건으로 끈다.
- 서비스를 배포하기 전에 `JWT_PRIVATE_KEY` 비밀 값을 넣는다. 없으면 로그인, 토큰 검사, `jwks.json`이 `500`을 낸다.
- 세션 식별자는 JWT의 `sub` 클레임(사용자 이름)으로 잡는다. API Shield의 JWT Validation에 `/.well-known/jwks.json`의 공개 키로
  토큰 설정을 만들면(토큰 위치는 `authorization` 헤더), 세션 식별자에서 JWT claim `$.sub`를 고를 수 있다.
- `docs/openapi.json`을 스키마 검증 기능에 올릴 때는 사본을 만들어 `servers`의 주소(`/api/v3`)를 실제 도메인이 들어간 주소로 바꾼다.
  이미지 업로드의 `application/octet-stream` 본문은 검사 대상이 아니라는 경고가 뜨는데, 그대로 두어도 된다.
