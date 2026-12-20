# 기능 설계

## 1. API (mock-petstore-service)

기준 문서: Swagger Petstore v3 OpenAPI 3.0. 이 서비스에 맞춘 최종 스펙은 [`docs/openapi.json`](../docs/openapi.json)이고,
화면에서 볼 수 있도록 같은 파일을 `mock-petstore-service/public/openapi.json`에도 둔다.
기본 경로는 `/api/v3`.

### 1.1 Operation 목록

| # | 메서드와 경로 | operationId | 입력 | 성공 응답 |
|---|---|---|---|---|
| 1 | `POST /pet` | addPet | 본문 Pet (`name`, `photoUrls` 필수) | 200 Pet |
| 2 | `PUT /pet` | updatePet | 본문 Pet (`id` 필수) | 200 Pet |
| 3 | `GET /pet/findByStatus` | findPetsByStatus | `status` = available \| pending \| sold (기본 available) | 200 Pet[] |
| 4 | `GET /pet/findByTags` | findPetsByTags | `tags` (반복 또는 쉼표 구분) | 200 Pet[] |
| 5 | `GET /pet/{petId}` | getPetById | 경로 정수 | 200 Pet |
| 6 | `POST /pet/{petId}` | updatePetWithForm | 쿼리 `name`, `status` | 200 Pet |
| 7 | `DELETE /pet/{petId}` | deletePet | 헤더 `api_key` (선택) | 200 |
| 8 | `POST /pet/{petId}/uploadImage` | uploadFile | 본문 `application/octet-stream`, 쿼리 `additionalMetadata` | 200 ApiResponse |
| 9 | `GET /store/inventory` | getInventory | 없음 | 200 `{ 상태: 개수 }` |
| 10 | `POST /store/order` | placeOrder | 본문 Order (`petId` 필수) | 200 Order |
| 11 | `GET /store/order/{orderId}` | getOrderById | 경로 정수 | 200 Order |
| 12 | `DELETE /store/order/{orderId}` | deleteOrder | 경로 정수 | 200 |
| 13 | `POST /user` | createUser | 본문 User (`username` 필수) | 200 User |
| 14 | `POST /user/createWithList` | createUsersWithListInput | 본문 User[] | 200 User (마지막 사용자) |
| 15 | `POST /user/login` | loginUser | 본문 `{ username, password }` | 200 `{ token, tokenType, expiresAt }` + 헤더 |
| 16 | `GET /user/logout` | logoutUser | 없음 | 200 |
| 17 | `GET /user/{username}` | getUserByName | 경로 문자열 | 200 User |
| 18 | `PUT /user/{username}` | updateUser | 본문 User | 200 User |
| 19 | `DELETE /user/{username}` | deleteUser | 경로 문자열 | 200 |

### 1.2 공통 동작

- 오류 응답은 `{ "code": <HTTP 상태>, "type": "error", "message": "…" }`.
  - `400` 잘못된 ID·쿼리·본문, `401` 토큰 문제, `403` 지울 수 없는 연습용 계정, `404` 대상이 없거나 남의 것, `405` 정의되지 않은 메서드, `413` 본문 초과, `415` JSON이 아닌 본문, `500` 서명 키 미설정.
- `id`는 서버가 정한다 (초기 데이터와 겹치지 않게 1000부터). 만드는 요청(addPet, placeOrder, createUser, createUsersWithListInput)이 `id`를 보내면 `400`.
- `photoUrls`에는 이 사이트의 그림 경로(`/photos/<파일>.jpg` 등)만 넣을 수 있다. 다른 호스트의 주소는 `400`. 화면 쪽은 `Content-Security-Policy: img-src 'self'`로 한 번 더 막는다.
- 경로에 `%`가 있으면 `400`. 퍼센트 인코딩이 필요한 경로가 없으므로 디코딩을 아예 하지 않는다.
- `placeOrder`의 `petId`는 상태가 `available`인 펫이어야 한다. 아니면 `400`.
- 본문 최대 크기: JSON 64KB, 이미지 1MB.
- 사용자 응답에는 `password`를 넣지 않는다.
- POST 본문은 모두 JSON이다. 예외 둘은 원본 스펙이 그렇게 정의한 것이다:
  `POST /pet/{petId}`(쿼리 `name`, `status`, 본문 없음)와 `uploadImage`(이미지 바이트, `application/octet-stream`).

### 1.2.1 인증 (JWT)

- `POST /user/login`이 저장된 사용자의 비밀번호를 확인하고 JWT(ES256)를 준다. 헤더에 `kid`(공개 키 지문)가 들어간다. 클레임은 `sub`(사용자 이름), `uid`(사용자 id), `iat`, `exp`, `jti`, `iss`.
- 이후 요청은 `Authorization: Bearer <token>` 헤더에 싣는다. 유효 시간은 `TOKEN_TTL_SECONDS`(기본 3600초).
- 서명 키는 EC P-256 개인 키 `JWT_PRIVATE_KEY`(비밀 값, JWK 한 줄). `npm run keygen`으로 만들고, 로컬은 `.dev.vars`, 배포본은 `wrangler secret put JWT_PRIVATE_KEY`로 넣는다.
- 공개 키는 `GET /.well-known/jwks.json`에 JWKS로 내보낸다. 서비스 밖(예: API Shield JWT Validation)에서 비밀 값 없이 토큰을 검증할 수 있다.
  이 주소는 Petstore의 19개 operation에 들지 않는 부가 경로다.
- 토큰이 필요한 operation (13개): addPet, updatePet, updatePetWithForm, deletePet, uploadFile, placeOrder, getOrderById,
  deleteOrder, createUsersWithListInput, logoutUser, getUserByName, updateUser, deleteUser.
- 토큰 없이 되는 operation (6개): findPetsByStatus, findPetsByTags, getPetById, getInventory, createUser(가입), loginUser.
- `GET`·`PUT`·`DELETE /user/{username}`은 토큰의 `sub`와 경로의 사용자가 같아야 한다. 다르면 없는 사용자와 똑같이 `404`.
- 토큰의 `uid`가 지금 그 이름을 쓰는 계정의 id와 다르면 `401`. 탈퇴한 이름으로 누가 다시 가입해도 예전 토큰은 통하지 않는다.
- 토큰이 없거나, 서명이 틀리거나, 만료됐거나, 폐기됐거나, 사용자가 지워졌으면 `401`과 `WWW-Authenticate: Bearer` 헤더.
- 로그아웃과 탈퇴는 그 토큰의 `jti`를 폐기 목록에 넣는다. 목록은 만료 시각이 지나면 정리한다.

### 1.2.2 소유자 확인

- 펫과 주문은 만든 사용자(토큰의 `sub`)의 것이다. 소유자는 저장 레코드에만 적고 응답에는 넣지 않는다.
- 펫: 조회(getPetById, findByStatus, findByTags, getInventory)는 누구나 된다. 변경(updatePet, updatePetWithForm, uploadFile, deletePet)은 소유자만 된다.
- 주문: getOrderById와 deleteOrder는 소유자만 된다.
- 소유자가 아니면 대상이 없을 때와 똑같이 `404`를 준다. 번호를 바꿔 가며 남의 것이 있는지 알아낼 수 없다. 거부한 요청은 누가 무엇을 요청했는지 로그에 남긴다.
- 초기 데이터의 소유자: 펫 1~4번과 주문 1번은 alex, 펫 5~8번과 주문 2번은 sam, 펫 9~12번과 주문 3번은 jordan.
- 탈퇴하면 그 사용자의 펫과 주문도 지운다. 연습용 계정 셋은 지울 수 없다(`403`).
- `npm test`가 두 계정으로 서로의 펫·주문·계정에 대한 모든 요청이 `404`인지 확인한다.

### 1.3 원본과 다른 점

| 항목 | 원본 | 여기 |
|---|---|---|
| 본문 형식 | JSON, XML, form | JSON만 |
| 로그인 | `GET`, 쿼리에 `username`·`password`, 아무 값이나 통과 | `POST`, JSON 본문. 저장된 사용자의 비밀번호가 맞아야 200, 아니면 400. 비밀번호가 URL에 남지 않는다 |
| 로그인 응답 | 문자열 | `{ token, tokenType: "Bearer", expiresAt }` (JWT) |
| 이미지 업로드 | 파일 저장 | 바이트는 저장하지 않고 크기만 확인한 뒤, 해당 펫의 `photoUrls`에 고정 그림(`/photos/uploaded.jpg`) 경로를 추가한다 |
| 인증·권한 | OAuth(`petstore_auth`), `api_key` 선언만 | `bearerAuth`(JWT)를 실제로 검사한다 (1.2.1). `petstore_auth`는 뺐고, `deletePet`의 `api_key` 헤더는 받기만 한다 |
| 저장 개수 | 제한 없음 | 종류별 `MAX_RECORDS`(기본 300)를 넘으면 오래된 것부터 삭제 |
| 사용자 생성 | 같은 이름 덮어씀 | 이미 있는 `username`이면 400 |
| 사용자 수정 | 본문 전체로 교체 | 본문에 없거나 `null`인 필드는 기존 값을 유지, `username`은 경로 값으로 고정 |
| 사용자 일괄 생성 | 하나씩 저장 | 전부 아니면 전무: 하나라도 형식이 틀리거나 이름이 겹치면 아무도 저장하지 않고 400 |
| 소유자 | 없음 | 펫과 주문은 만든 사용자의 것이다. 남의 펫은 바꿀 수 없고 남의 주문은 볼 수 없다 (1.2.2). 직원·고객 같은 역할 구분은 없다 |
| `id` | 요청이 정할 수 있음 | 서버만 정한다. 만드는 요청이 `id`를 보내면 400 |
| `photoUrls` | 아무 문자열 | 이 사이트의 `/photos/` 경로만 |
| 주문의 `petId` | 확인 안 함 | `available` 상태인 펫이어야 한다 |
| 탈퇴 | 사용자만 삭제 | 그 사용자의 펫과 주문도 삭제. 연습용 계정은 삭제 불가 |
| 초기 데이터 | 재시작 때만 복원 | 1시간마다 초기 데이터 12·3·3건을 원래 값으로 되돌린다 (그 밖의 데이터는 그대로) |

### 1.4 초기 데이터

펫 12 (그림은 `/photos/pet-<id>.jpg`):

| id | name | category | tags | status |
|---|---|---|---|---|
| 1 | Mochi | Dogs | friendly, small | available |
| 2 | Biscuit | Dogs | playful | available |
| 3 | Juno | Dogs | trained, large | pending |
| 4 | Nabi | Cats | calm, indoor | available |
| 5 | Pepper | Cats | playful | available |
| 6 | Olive | Cats | calm | sold |
| 7 | Kiwi | Birds | vocal, small | available |
| 8 | Sunny | Birds | vocal | pending |
| 9 | Clover | Rabbits | calm, small | available |
| 10 | Hazel | Rabbits | friendly | sold |
| 11 | Finn | Fish | small | available |
| 12 | Coral | Fish | small, colorful | available |

사용자 3: `alex`, `sam`, `jordan` (비밀번호는 모두 `petstore-demo`). 주문 3: id 1~3.

## 2. 화면 (mock-petstore-service/public)

같은 출처의 `/api/v3`만 호출하는 정적 페이지다. 화면의 모든 동작은 실제 API 호출이며, 19개 operation이 모두 화면에서 쓰인다.

| 영역 | 사용자가 하는 일 | 호출 |
|---|---|---|
| 진열 | 상태(분양 가능·예약 중·분양 완료)별로 펫 보기 | `GET /pet/findByStatus` |
| 진열 | 태그로 찾기 | `GET /pet/findByTags` |
| 상세 | 펫 한 마리 자세히 보기 | `GET /pet/{petId}` |
| 주문 | 선택한 펫 주문하기 | `POST /store/order` |
| 주문 | 주문 번호로 조회, 취소 | `GET`·`DELETE /store/order/{orderId}` |
| 현황 | 상태별 재고 수 보기 | `GET /store/inventory` |
| 계정 | 가입, 로그인, 로그아웃 | `POST /user`, `POST /user/login`, `GET /user/logout` |
| 계정 | 내 정보 보기, 수정, 탈퇴 | `GET`·`PUT`·`DELETE /user/{username}` |
| 매장 관리 | 직원 로그인, 로그아웃 | `POST /user/login`, `GET /user/logout` |
| 매장 관리 | 펫 등록, 전체 수정 | `POST /pet`, `PUT /pet` |
| 매장 관리 | 이름·상태만 빠르게 변경 | `POST /pet/{petId}?name=&status=` |
| 매장 관리 | 사진 올리기, 펫 삭제 | `POST /pet/{petId}/uploadImage`, `DELETE /pet/{petId}` |
| 매장 관리 | 직원 계정 여러 개 한 번에 만들기 | `POST /user/createWithList` |

화면 규칙

- API가 응답하지 않아도 화면이 비지 않는다. 진열 영역은 초기 데이터와 같은 내용을 HTML에 미리 담고, 응답이 오면 바꿔 그린다.
- 요청 결과(성공·실패)는 해당 폼 바로 아래에 보여 준다.
- 로그인하면 토큰을 `sessionStorage`에 두고 모든 API 호출에 `Authorization` 헤더로 싣는다. `401`을 받으면 토큰을 지우고 로그인 전 상태로 돌아간다.
- 디자인 결정과 경과는 아래 2.1에 기록한다.

### 2.1 디자인 결정

- 가게 이름: 포야모(Poyamo). 지어낸 이름이며, 같은 이름의 반려동물 업체가 검색되지 않는 것을 확인했다(`public/names.json`).
- 외부 저작물 없음: 마크업, 스타일(`site.css`), 동작 코드(`js/`), 그림까지 모두 이 프로젝트를 위해 직접 썼다.
  CSS 프레임워크, UI 키트, 웹 글꼴, 사진, 아이콘 세트를 쓰지 않는다.
- 글꼴: 방문자 기기에 있는 시스템 글꼴만 쓴다. 제목은 명조 계열(`--display`), 본문은 고딕 계열(`--text`) 스택이다. 글꼴 파일을 내려받지 않는다.
- 색: 밀가루색 바탕(`#f6f1e7`)에 테라코타 강조(`#a3472b`), 주문 조회 영역만 짙은 테라코타 띠(`#933d25`).
- 그림: `mock-petstore-service/art/draw.mjs`가 도형 좌표로 그린 평면 일러스트다. `art/render.sh`가 jpg·webp로 바꾼다.
- `index.html` 구성: 히어로(그림 위 글 상자) → 진열(재고 수, 상태·태그 찾기, 종류별 묶음) → 분양 방식 한 문장 → 주문서 → 세 단계 → 주문 조회·취소 → 계정 → 마무리.
- `manage.html` 구성: 히어로 → 직원 로그인 → 등록·전체 수정 → 직원 계정 일괄 생성 → 이름·상태 변경, 사진 올리기, 삭제.
- 움직임: 히어로가 한 번 떠오르고, 세 단계 카드가 화면에 들어올 때 한 번 나타난다. 카드와 버튼은 포인터에 반응한다.
  `prefers-reduced-motion`이면 모두 멈춘다.
- 폼 검사: 브라우저 기본 검사(`required`, `pattern`)를 쓰고, API의 응답은 폼 바로 아래 줄에 적는다.
- 경과: 첫 화면은 외부 UI 키트, 사진, 글꼴 파일로 만들었다. 공개 배포에 맞춰 이를 모두 걷어내고 같은 구성과 색으로 직접 다시 썼다.

## 3. 시퀀스 세트 (test-traffic-generator)

모두 정상 사용자 흐름이며 모든 단계가 2xx로 끝나야 한다. 8개를 합치면 19개 operation을 모두 호출한다.

| id | 흐름 | 단계 | 가중치 |
|---|---|---|---|
| `browse` | 둘러보기 | findByStatus(available) → getPetById ×2 → findByTags | 5 |
| `inventory-check` | 현황 확인 | getInventory → findByStatus(pending) → findByStatus(sold) | 2 |
| `signup-and-order` | 가입 후 첫 주문 | createUser → login → findByStatus → getPetById → placeOrder → getOrderById → logout | 3 |
| `returning-order-cancel` | 기존 고객의 주문과 취소 | login(초기 사용자) → getUserByName → findByStatus → placeOrder → getOrderById → deleteOrder → logout | 3 |
| `profile-update` | 내 정보 수정 후 탈퇴 | createUser → login → getUserByName → updateUser → getUserByName → deleteUser (탈퇴가 토큰을 폐기) | 2 |
| `staff-add-pet` | 직원의 펫 등록과 내리기 | login → addPet → uploadFile → getPetById → updatePet → updatePetWithForm → getInventory → deletePet → logout | 2 |
| `staff-sell-and-remove` | 판매 처리와 정리 | login → addPet → placeOrder → updatePetWithForm(sold) → getOrderById → deletePet → logout | 2 |
| `staff-onboarding` | 직원 계정 일괄 생성 | login(직원) → createUsersWithListInput → logout → (login → getUserByName → deleteUser) ×2 | 1 |

실행 규칙

- 매분 cron이 `SEQUENCES_PER_RUN` 범위에서 개수를 정하고, 가중치에 따라 시퀀스를 뽑아 차례로 실행한다.
- 단계 사이에 0.2~1.5초를 무작위로 쉰다.
- 로그인 뒤 받은 JWT를 같은 시퀀스의 이후 요청에 `Authorization: Bearer` 헤더로 싣는다. 로그아웃하면 버린다.
- 한 단계가 2xx가 아니면 그 시퀀스를 멈추고 실패로 기록한다. 다른 시퀀스는 계속한다.
- 모든 요청의 `User-Agent`는 `petstore-traffic-generator/1.0`이다. 대상 쪽에서 생성기 트래픽을 구분할 수 있다.
- 비밀 값 `GENERATOR_KEY`가 있으면 모든 요청에 `x-traffic-generator: <값>` 헤더를 붙인다. User-Agent는 누구나 흉내 낼 수 있으므로,
  대상 영역에서 챌린지를 건너뛰게 할 때는 이 헤더 값으로 판단한다.
- `fetch` 핸들러: `GET /`는 시퀀스 목록과 설정을 돌려준다. `POST /run`은 수동 실행이며 `ALLOW_MANUAL_RUN`이 `"true"`일 때만 동작한다
  (`npm run dev`가 켠다). `?sequence=<id>`는 하나, `?sequence=all`은 전부 한 번씩, 없으면 무작위. `?fast=1`은 대기를 생략한다.
