# 요리미치 YORIMICHI

일본 음식점 정보와 개인 방문 계획을 함께 관리하는 로컬 웹앱

[日本語の説明](README.ja.md)

## 주요 기능

- 285곳·13지역·13음식 분류 탐색과 예약 방식 필터
- 실제 사진 50곳과 확인한 예약 안내 104곳
- 즐겨찾기·메모·방문 일정·백업·최대 3곳 비교
- 실제 식당 정보와 분리된 가상 예약·웨이팅 체험

## 기술과 구조

HTML · CSS · JavaScript · Node.js · SQLite

브라우저 개인 기록 + Node.js API → 별도 SQLite 데모 대기열·예약

주요 파일: `server.mjs / queue-store.mjs / reservation-store.mjs / public/app.js`

## 실행

필요 환경: Node.js 26 이상과 npm.

```sh
npm ci
npm start
```

브라우저에서 http://127.0.0.1:8891/ 를 엽니다.

## 검사

```sh
npm test
```

## 현재 범위

실제 매장 예약·결제·실시간 대기와 Google 유료 API는 미연결입니다. 전국 전체 또는 평점 3.8 이상 전수 목록이 아닙니다. 사진·예약 안내에는 확인 범위가 있습니다.

## 제작 과정과 기여

기능과 우선순위, 화면 흐름과 개선 방향을 정하고 생성형 AI를 활용해 구현·수정을 진행한 개인 프로젝트입니다. 프로젝트의 구현 기능과 본인이 직접 작성·수정·설명할 수 있는 범위를 구분합니다. 실제 운영사·군 시스템의 공식 서비스가 아닙니다.

## GitHub Pages

`docs/index.html`은 별도의 서버가 필요 없는 소개 페이지입니다. 공개 저장소에서 Settings → Pages → Deploy from a branch → main → /docs로 게시할 수 있습니다. GitHub Pages는 이 앱의 Java·Node.js·Python 서버와 DB를 실행하지 않으므로, 소개 페이지 공개와 앱 전체 배포는 구분합니다. 기본 github.io 주소를 쓰며 유료 도메인이나 별도 호스팅을 설정하지 않습니다.

## 공개 소스 범위

실제 DB·예약·일정·대화·API 키·로그·브라우저 기록·기존 백업·환경 설정·화면 캡처는 제외했습니다. 새 환경에서 데이터를 새로 생성합니다. 실제 개인 데이터가 생기는 `data`, `.local`, `.state`는 `.gitignore`로 제외합니다.

코드 전체에 새 배포 라이선스를 부여하지 않았습니다. 외부 사진·폰트·의존성은 해당 출처와 라이선스가 따로 적용됩니다. `THIRD_PARTY_NOTICES.md`를 확인하세요.

사진별 출처·저작자·라이선스는 PHOTO_CREDITS.md와 photo-credits.json, 앱의 크레딧 화면을 함께 확인하세요. 소스 수정 후 공개 자료는 `npm run pwa:build`로 갱신합니다.

## Portfolio

[GitHub · 프로젝트 목록 / リポジトリ一覧](https://github.com/sbm990805-collab?tab=repositories)
