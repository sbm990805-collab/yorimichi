# よりみち / YORIMICHI MVP API contract

Temporary name. Original frontend in public/. Node26+SQLite backend. Fictional restaurants only. Default Japanese, Korean+English language toggle. Backend port8891. HARU remains untouched on8877.

## Pages

- `/`: discover fictional restaurants; areas/categories/search/open-only/sort; favorites browser-local.
- `/s/:storeId`: store profile, public store QR, wait joining.
- `/mine`: own waiting tickets only, browser-cookie based, not phone-number lookup.
- `/staff`: local-only demo staff console with explicit consent and store-scoped session.
- `/guide`: honest usage/QR/contact/notification demo boundaries.

## Transport

JSON `{error:code}` errors. Dates epoch milliseconds. Native fetch same-origin credentials. All mutating requests JSON+Origin. No cross-origin API. SSE `/api/events` emits `update` events with PUBLIC `{revision,at,storeId,reason}` only; debounce refresh GET bootstrap/mine/staff. Connection banner, verification polling5s alongside SSE, stop excessive polling when document hidden. No browser notification permission auto-request. In-app state only; SMS/LINE/email/phone verification/webpush are NOT connected. Show this limitation prominently, including page-closed call loss. Preserve open form draft/focus during realtime refresh.

## Public/customer

GET `/api/bootstrap` => `{app:'yorimichi',demo:true,stores:[Store],capabilities:{sms:false,phoneVerification:false,line:false,webPush:false},publicBase,phoneReady}`.
GET `/api/stores/:id` => `{store:Store,qr:{url,png,phoneReady}}`; png is same-origin path `/api/stores/:id/qr.png`, URL uses private LAN if possible. Static store QR contains only public shop URL and is NOT proof of physical presence. QR download via anchor download works. Only localhost/private LAN demo, not internet deployed.
GET `/api/mine` => `{entries:[Ticket],activeEntry:Ticket|null,notifications:[{id,entryId,kind,createdAt}],demo:true}`. History sorted latest first. One active(waiting/called) per visitor across all stores and per normalized phone. Duplicate errors disclose no other ticket/owner info.
POST `/api/waits` `{storeId,partySize:1..10,seatPreference:'any'|'table'|'counter',contactMode:'phone'|'browser',phoneCountry:'JP'|'KR'|'INTL',phone:string,acceptDemo:true,idempotencyKey:uuid}` =>201 `{entry:Ticket}` (200 retry). Phone not verified; use test numbers only, full phone never persisted or returned. HMAC digest+last4 only. Phone-free browser ticket is optional for tourists; cookie must be retained, no SMS recovery.
POST `/api/mine/:id/:action` actions:

- `cancel` `{}`
- `away` `{away:boolean}` marks exploring nearby, retains original FIFO position.
- `return` `{}` records customer returned, does NOT mark seated.
- `extension` `{}` requests one +5min grace when called, staff approval required; request alone does not extend deadline.
  =>`{entry:Ticket}`. No OTP or identity claims. Queue is NOT seat/time reservation.

Store = `{id,name:{ja,ko,en},area:{ja,ko,en},city:'tokyo'|'osaka'|'kyoto',category:'ramen'|'udon'|'teishoku'|'cafe',description:{ja,ko,en},hours:string,budget:string,capacityMax:10,averageMinutes:int,graceMinutes:int,accepting:boolean,waitingGroups:int,calledGroups:int,waitingPeople:int,estimate:{min,max,source:'demo_settings'},menu:[{name:{ja,ko,en},price:int}],demo:true}`. waitingGroups counts active waiting+called. No fake ratings/reviews or exact GPS/address claims. Hours/budget fictional informational, actual demo intake controlled by accepting. Category tags localize client-side. Estimate based on configurable demo turnover interval; NOT precise/AI prediction.
Ticket = `{id,storeId,number:string,partySize,seatPreference,state:'waiting'|'called'|'seated'|'cancelled'|'missed'|'expired',joinedAt,calledAt,deadlineAt,expiresAt,ahead:int,estimate:{min,max,source:'demo_settings'},away:boolean,arrivedAt,extension:{requested:boolean,decision:null|'pending'|'approved'|'denied',used:boolean},contact:{mode,masked:string|null,verified:false},isSample:boolean,version:int}`. Phones absent from public/SSE, masked only on owned+staff rows. `ahead` counts preceding still-active groups, called ticket0. Show return-soon notice at ahead<=2. Expire waiting at business-day boundary or6h; called expires after grace. Dates JST. Initial fictional queues seeded once; mark sample rows; user joins persist on server restart. No private ticket QR required, only shop QR.

## Staff (loopback only + explicit store-scoped demo session)

GET `/api/staff/session` => `{active,storeId,expiresAt,mode:'local-demo'}`.
POST `/api/staff/session` `{storeId,acceptLocalDemo:true}` =>same. HttpOnly staff cookie scope/api/staff,30min. Not real merchant auth. Staff page must show gate+checkbox, dropdown store, 'start local demo'. Switching store needs a new explicit consent action. DELETE same path ends session.
GET `/api/staff/queue` =>`{store,entries:[Ticket],metrics:{waitingGroups,calledGroups,seatedToday,cancelledToday,missedToday}}`. All active plus recent history (no other store). No secret/hash/raw phones.
POST `/api/staff/settings` `{accepting:boolean,averageMinutes:2..20}` =>`{store}`.
POST `/api/staff/call-next` `{idempotencyKey:uuid,acceptDemoCall:true}` =>`{entry}`. FIFO transactional. Store-specific, cannot call another store, may have multiple called groups. Call writes in-app event, never fake 'SMS sent'.
POST `/api/staff/entries/:id/action` `{action:'seat'|'miss'|'approve-extension'|'deny-extension'}` =>`{entry}`. Only own store; seat/miss only called; state-specific race checks. Extension one-time +5min and never past expiry. Can seat after return, no automatic admission from customer return.
POST `/api/staff/demo-arrival` `{partySize?:1..10}` =>`{entry}` adds clearly labeled synthetic queue row only, for demo comparisons.

Errors: invalid_request, invalid_store, invalid_phone, invalid_party_size, invalid_seat_preference, consent_required, store_paused, queue_full, already_waiting, not_found, invalid_state, extension_unavailable, staff_required, staff_expired, scope_forbidden, local_only, origin_forbidden, rate_limited, no_waiting, idempotency_conflict, server_error.

## Frontend brief

Original minimal cream/coral UI, not a Tableling/Tabelog clone. Working features over placeholder buttons. Temporary plain wordmark 'よりみち' + YORIMICHI, no external photos necessary. Clear non-disruptive fiction/demo labels on every flow. Restaurant browse, detailed profile/menu budget, join modal/form (phone OR browser-only), owned live ticket with progress/ahead/range/away/returned/cancel/extension, store QR modal with actual PNG and link copy; staff dashboard. Japanese defaults, all UI and errors ko/en translated. Responsive desktop1440 + mobile390/320, restore desktop after QA. Inline SVG icons, no emoji characters. Every button wired or genuinely disabled with reason. Standard HTML dialogs for confirmations, no browser confirm(). Min24px tap targets, safe text escaping, avoid innerHTML for raw input. Preserve drafts during SSE updates, handle network errors and idempotent retries. Client routing history API. Demo voice/SMS not simulated as delivered. No account login/review/rating/reservation pretending to be implemented.

## Google 추가 검색 준비 (기본 비활성)
- `GET /api/places/status`: 공개 설정/카운터 메타데이터만. 키·환경값·Google 조회 없음. 현재 서버 라우트 적용 차단 여부는 PLACES_REPORT.md 참고.
- `POST /api/places/search`: 같은 출처 JSON. 최초 `{region,category,language}`; category=custom이면 cuisine/kind 추가. 이어보기는 서버가 반환한 임시cursor만 전달한다. 원시Google토큰은 브라우저로 보내지 않는다.
- 결과source=`google_places`, 평점/리뷰수/영업상태/지도URL/제공자/페이지/사용량. Google 결과·API 응답은 cache-control:no-store이며 SW/DB/개인기록/정적파일에 저장하지 않는다.
- 기본 disabled/0은503 places_disabled 또는places_limit_zero이며 Google호출0. 누적한도429·타임아웃504·설정503·잘못된조건400·만료cursor410. 상류오류본문/키를 전달하지 않음. 자동 재시도 없음.
- 환경조건·유료실조회 미검증/약관 게이트는 PLACES_SETUP.md에 기록.
