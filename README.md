# 홀덤 나이트 🃏

친구들과 각자 폰/컴퓨터로 접속해서 즐기는 텍사스 홀덤(노리밋) 사이트예요.
실제 돈은 오가지 않고 게임용 칩만 사용해요. 외부 패키지가 하나도 없어서 `npm install` 없이 바로 실행돼요.

## 기능
- 방 만들기 → 5자리 코드 / 초대 링크 공유 → 최대 9명 입장
- 블라인드, 콜·체크·레이즈·올인, 사이드팟, 스플릿팟, 족보 자동 판정
- 상대 패는 서버에만 있어서 개발자 도구로도 볼 수 없어요
- 차례 제한시간(시간 초과 시 자동 체크/폴드), 새로고침해도 자리 유지
- 리바이, 손익 점수판, 채팅, 핸드 기록
- 방장: 시작/일시정지, 블라인드·제한시간 변경, 플레이어 내보내기

## 내 컴퓨터에서 실행해 보기
[Node.js](https://nodejs.org) 18 이상을 설치한 뒤 이 폴더에서:

```
node server.js
```

브라우저에서 http://localhost:3000 을 열면 돼요. (같은 와이파이의 친구는 `http://내컴퓨터IP:3000`)

## 친구들과 하려면: 인터넷에 무료로 올리기 (Render 기준, 약 5분)
1. 이 폴더를 GitHub 저장소로 올려요 (github.com → New repository → 파일 업로드).
2. https://render.com 가입 → **New → Web Service** → 방금 만든 저장소 선택.
3. 설정:
   - Runtime: **Node**
   - Build Command: 비워두거나 `echo ok`
   - Start Command: `node server.js`
   - Instance Type: **Free**
4. **Create Web Service** → 잠시 후 나오는 `https://이름.onrender.com` 주소를 친구들에게 보내면 끝!

> 무료 플랜은 15분간 아무도 접속하지 않으면 잠들어요. 다시 처음 열 때 30초~1분 정도 걸리니 게임 전에 미리 한 번 열어두세요.
> 서버가 재시작되면 진행 중인 방은 사라져요(방 정보는 메모리에만 저장).

Railway, Fly.io 등 Node.js를 지원하는 다른 곳도 Start Command만 `node server.js`로 하면 똑같이 동작해요.

## 파일 구성
- `server.js` — 웹 서버, 방 관리, 실시간 전송(Server-Sent Events)
- `poker.js` — 게임 규칙, 족보 판정, 사이드팟 계산
- `public/index.html` — 게임 화면
- `test/sim.js` — 족보 테스트 + 무작위 수천 핸드 시뮬레이션 (`npm test`)
