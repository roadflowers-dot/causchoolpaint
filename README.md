# 🎨 CAU 스쿨 페인트

Google 로그인 또는 방문자로 입장해서 **봇, 온라인 플레이어들과 페인트를 쏘며** 맵을 우리 팀 색으로 칠하는 웹 게임입니다.

배포 주소: **https://causchoolpaint.web.app** (Firebase 무료 Spark 요금제)

## 게임 규칙
- 블루 vs 오렌지, 팀당 4명. 사람이 모자라면 봇이 자동으로 채웁니다.
- 3분 동안 더 넓은 면적을 칠한 팀이 승리 (연습 모드는 2분).
- 우리 팀 색 위에서는 빠르게 움직이고 잉크가 빨리 찹니다. 상대 색 위에서는 느려집니다.
- 상대에게 페인트를 맞혀 체력을 0으로 만들면 처치! 3초 뒤 스폰 지역에서 부활합니다.
- 무기 5종: 페인트 소총(균형), 롱 블래스터(장거리·한 방), 스프레이건(근거리·넓게 칠하기), 페인트 산탄총(5발 산탄), 페인트 폭탄(넓은 폭발)

## 조작법
| | PC | 모바일 |
|---|---|---|
| 이동 | WASD / 방향키 | 화면 왼쪽 드래그 |
| 조준 | 이동하는 방향(정면)으로 자동 | 이동하는 방향(정면)으로 자동 |
| 발사 | 스페이스 / J / 클릭 | 화면 오른쪽 누르고 있기 |

## 구조
빌드 도구 없이 순수 HTML/CSS/JS(ES 모듈)로 만들었습니다.

```
public/
  index.html          화면(로그인 · 메뉴 · 게임 · 결과)
  css/style.css
  js/main.js          화면 흐름, 로그인, 랭킹
  js/firebase.js      Firebase SDK 로드 (/__/firebase/init.json 에서 설정 자동 로드)
  js/firebase-config.js  Firebase Hosting 밖에서 실행할 때만 쓰는 설정
  js/net.js           Realtime Database 매칭/동기화
  js/game.js          게임 엔진 (이동, 총알, 페인트, 렌더링, HUD)
  js/bots.js          봇 AI
  js/map.js           맵, 충돌, 길찾기
  js/paint.js         바닥 페인트 & 점수 계산
  js/constants.js     밸런스 값 (무기, 시간, 팀 인원 등)
database.rules.json   Realtime Database 보안 규칙
firebase.json         Hosting / Database 설정
```

### 온라인 동작 방식 (Cloud Functions 없이 무료 요금제로 동작)
- **매칭**: `mm` 노드를 트랜잭션으로 갱신해서, 60초 이상 남은 방에 자리가 있으면 참가하고 아니면 새 방을 만듭니다.
- **동기화**: 각 플레이어가 초당 10번 자기 위치와 새로 쏜 총알을 `rooms/{id}/players/{uid}`에 씁니다. 총알 궤적과 페인트는 각 브라우저에서 같은 규칙으로 계산합니다.
- **방장**: 가장 먼저 들어온 사람이 봇을 움직이고, 6초마다 페인트 상태를 저장하고, 최종 결과를 기록합니다. 방장이 나가면 다음 사람이 자동으로 이어받습니다.
- **청소**: 새 방이 만들어질 때 30분 지난 방을 지워서 무료 저장 용량을 아낍니다.
- **랭킹**: Google 로그인 사용자의 온라인 대전 결과만 `lb/{uid}`에 저장 (점수 = 칠한 칸 수).

## 배포 방법
1. [Firebase 콘솔](https://console.firebase.google.com)에서 `causchoolpaint` 프로젝트를 엽니다.
2. **Authentication → 로그인 방법**에서 **Google**과 **익명(Anonymous)** 을 사용 설정합니다.
   - 익명을 켜지 않으면 방문자는 오프라인 봇 연습만 할 수 있습니다.
3. **Realtime Database → 데이터베이스 만들기** (위치 아무 곳, 잠금 모드로 시작해도 됩니다 — 배포 시 규칙이 덮어씌워집니다).
4. 터미널에서:
   ```bash
   npm install -g firebase-tools
   firebase login
   firebase deploy
   ```
   `firebase deploy`가 Hosting과 Database 규칙을 함께 올립니다.

Firebase Hosting에 올리면 `/__/firebase/init.json`이 자동으로 제공되므로 API 키 등을 코드에 넣을 필요가 없습니다.

## 로컬에서 실행
```bash
cd public && python3 -m http.server 8000
```
http://localhost:8000 에서 **방문자로 입장 → 봇과 연습** 이 바로 됩니다 (Firebase 설정이 없으면 오프라인 모드).

온라인 기능까지 로컬에서 시험하려면 에뮬레이터를 사용하세요:
```bash
firebase emulators:start
```
그리고 http://localhost:5000/?emu=1 로 접속합니다.

## 무료 요금제 한도 참고
Realtime Database Spark 요금제는 동시 접속 100명, 월 10GB 다운로드, 1GB 저장입니다.
한 방(8명)이 꽉 찬 경기 1판에 대략 수십 MB 정도 사용하므로, 학교 수업/동아리 규모에는 충분합니다.
밸런스나 전송 빈도는 `public/js/constants.js`에서 조정할 수 있습니다 (`NET_HZ`, `MATCH_MS`, `TEAM_SIZE` 등).
