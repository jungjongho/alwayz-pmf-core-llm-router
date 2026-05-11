# llm-router (Node.js)

API 키 여러 개를 **Least-Connections** 알고리즘으로 분배하는 LLM 클라이언트.
가장 한가한 키에 요청을 보내고, 잔액 부족(402) 키는 자동 제외, rate limit(429) 시 다른 키로 재시도.

## 설치

```bash
npm install pmf-core-llm-router
# 또는
npm install git+https://github.com/your-org/llm-router-node.git
```

## .env 파일 설정

프로젝트 루트(package.json이 있는 폴더)에 `.env` 파일을 만들고 키를 넣으세요.

```
your-project/
├── .env          ← 여기
├── package.json
└── src/
    └── index.js
```

`.env` 내용:

```env
# OpenAI 키들 (OPENAI_API_KEY_ + 숫자)
OPENAI_API_KEY_0=sk-proj-xxxx
OPENAI_API_KEY_1=sk-proj-xxxx
OPENAI_API_KEY_2=sk-proj-xxxx

# DeepSeek 키들 (DEEPSEEK_API_KEY_ + 숫자)
DEEPSEEK_API_KEY_0=sk-xxxx
DEEPSEEK_API_KEY_1=sk-xxxx
DEEPSEEK_API_KEY_2=sk-xxxx
```

키 추가 시 `_3`, `_4` ... 이어서 추가하면 됩니다. 코드 수정 필요 없음.

## 사용법

```javascript
// 1. dotenv로 .env 파일 로드 (필수)
require("dotenv").config();

// 2. LLMRouter 생성
const { LLMRouter } = require("pmf-core-llm-router");

// OpenAI
const openai = new LLMRouter({ provider: "openai" });

// DeepSeek
const deepseek = new LLMRouter({ provider: "deepseek" });
```

### 기본 호출

```javascript
const response = await openai.chat({
  model: "gpt-4.1-nano",
  messages: [{ role: "user", content: "안녕하세요" }],
});

console.log(response.choices[0].message.content);
```

### DeepSeek 호출

```javascript
const response = await deepseek.chat({
  model: "deepseek-v4-flash",
  messages: [{ role: "user", content: "안녕하세요" }],
});
```

### 스트리밍

```javascript
const stream = await openai.stream({
  model: "gpt-4.1-nano",
  messages: [{ role: "user", content: "안녕하세요" }],
});

for await (const chunk of stream) {
  process.stdout.write(chunk.choices[0]?.delta?.content || "");
}
```

### 병렬 처리

```javascript
const results = await Promise.all(
  items.map((item) =>
    openai.chat({
      model: "gpt-4.1-nano",
      messages: [{ role: "user", content: item }],
    })
  )
);
```

### 옵션

```javascript
const router = new LLMRouter({
  provider: "openai",       // "openai" | "deepseek"
  keyPrefix: "MY_KEY_",     // 커스텀 prefix (기본: OPENAI_API_KEY_ / DEEPSEEK_API_KEY_)
  maxRetries: 5,            // 최대 재시도 횟수 (기본: 5)
});
```

### 키 상태 확인

```javascript
console.log(router.totalKeyCount);     // 전체 키 수
console.log(router.availableKeyCount); // 사용 가능한 키 수 (잔액 부족 제외)
```

## 기존 코드에서 마이그레이션

```javascript
// Before
const OpenAI = require("openai");
const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const res = await client.chat.completions.create({ ... });

// After
require("dotenv").config();
const { LLMRouter } = require("pmf-core-llm-router");
const client = new LLMRouter({ provider: "openai" });
const res = await client.chat({ ... });
```

바뀌는 것: `new OpenAI()` → `new LLMRouter()`, `client.chat.completions.create()` → `client.chat()`

## 동작 방식

1. 요청마다 **활성 요청이 가장 적은 키** 선택 (Least-Connections)
2. 429 (rate limit) → 다른 키로 자동 재시도
3. 402 (잔액 부족) → 해당 키 영구 제외 후 다른 키로 재시도
4. 그 외 에러 → 그대로 throw
