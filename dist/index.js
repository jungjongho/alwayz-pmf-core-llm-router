'use strict';

var OpenAI = require('openai');

function _interopDefault (e) { return e && e.__esModule ? e : { default: e }; }

var OpenAI__default = /*#__PURE__*/_interopDefault(OpenAI);

// src/index.ts
var BASE_URLS = {
  openai: void 0,
  deepseek: "https://api.deepseek.com"
};
var DEFAULT_PREFIXES = {
  openai: "OPENAI_API_KEY_",
  deepseek: "DEEPSEEK_API_KEY_"
};
var LLMRouter = class {
  apiKeys;
  baseURL;
  maxRetries;
  /** 키별 활성 요청 수 */
  activeCount = /* @__PURE__ */ new Map();
  /** 키별 클라이언트 캐시 */
  clients = /* @__PURE__ */ new Map();
  /** 비활성 키 (402 잔액 부족) */
  deadKeys = /* @__PURE__ */ new Set();
  constructor(options) {
    const { provider, maxRetries = 5 } = options;
    if (!Object.prototype.hasOwnProperty.call(BASE_URLS, provider)) {
      throw new Error(`\uC9C0\uC6D0\uD558\uC9C0 \uC54A\uB294 provider: ${provider}`);
    }
    this.baseURL = BASE_URLS[provider];
    this.maxRetries = maxRetries;
    const prefix = options.keyPrefix ?? DEFAULT_PREFIXES[provider];
    this.apiKeys = Object.entries(process.env).filter(([k]) => k.startsWith(prefix)).map(([, v]) => v).filter(Boolean);
    if (this.apiKeys.length === 0) {
      throw new Error(
        `API \uD0A4\uB97C \uCC3E\uC744 \uC218 \uC5C6\uC2B5\uB2C8\uB2E4. .env\uC5D0 ${prefix}0, ${prefix}1, ... \uD615\uD0DC\uB85C \uCD94\uAC00\uD558\uC138\uC694.`
      );
    }
    for (const key of this.apiKeys) {
      this.activeCount.set(key, 0);
    }
  }
  /** 현재 사용 가능한 키 수 */
  get availableKeyCount() {
    return this.apiKeys.filter((k) => !this.deadKeys.has(k)).length;
  }
  /** 전체 키 수 */
  get totalKeyCount() {
    return this.apiKeys.length;
  }
  getClient(apiKey) {
    let client = this.clients.get(apiKey);
    if (!client) {
      client = new OpenAI__default.default({
        apiKey,
        ...this.baseURL && { baseURL: this.baseURL }
      });
      this.clients.set(apiKey, client);
    }
    return client;
  }
  /** Least-Connections: 활성 요청이 가장 적은 키 선택 */
  pickLeastBusyKey() {
    let bestKey = null;
    let bestCount = Infinity;
    for (const key of this.apiKeys) {
      if (this.deadKeys.has(key)) continue;
      const count = this.activeCount.get(key) ?? 0;
      if (count < bestCount) {
        bestCount = count;
        bestKey = key;
      }
    }
    return bestKey;
  }
  /** 다른 키로 넘겨야 하는 에러인지 판별 */
  isKeyRotatableError(e) {
    if (e instanceof OpenAI__default.default.APIError) {
      return e.status === 429 || e.status === 402;
    }
    return false;
  }
  /** 402(잔액 부족)인지 판별 */
  isInsufficientBalanceError(e) {
    if (e instanceof OpenAI__default.default.APIError) {
      return e.status === 402;
    }
    return false;
  }
  async chat(params) {
    let lastError = null;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const key = this.pickLeastBusyKey();
      if (!key) {
        break;
      }
      const client = this.getClient(key);
      this.activeCount.set(key, (this.activeCount.get(key) ?? 0) + 1);
      try {
        const result = await client.chat.completions.create(params);
        return result;
      } catch (e) {
        if (this.isKeyRotatableError(e)) {
          if (this.isInsufficientBalanceError(e)) {
            this.deadKeys.add(key);
          }
          lastError = e;
          continue;
        }
        throw e;
      } finally {
        this.activeCount.set(key, (this.activeCount.get(key) ?? 1) - 1);
      }
    }
    throw lastError ?? new Error("\uBAA8\uB4E0 API \uD0A4\uAC00 \uC0AC\uC6A9 \uBD88\uAC00 \uC0C1\uD0DC\uC785\uB2C8\uB2E4");
  }
};

exports.LLMRouter = LLMRouter;
//# sourceMappingURL=index.js.map
//# sourceMappingURL=index.js.map